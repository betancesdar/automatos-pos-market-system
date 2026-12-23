import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService, AuditActor } from '../../common/audit.module';
import { Prisma, AccountType, JournalSourceType } from '@prisma/client';
import { buildSpreadsheet, readTabular, type SheetColumn } from '../../common/spreadsheet.util';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

interface CoaEntry {
  code: string; name: string; type: AccountType;
  nature?: string; isMovement?: boolean; description?: string; accountUse?: string;
  parentCode?: string; role?: string;
}

/** Plan de cuentas estándar RD — PCGA/NIIF simplificado con códigos jerárquicos */
const DEFAULT_COA: CoaEntry[] = [
  // ── 1 ACTIVOS ──
  { code: '1', name: 'Activos', type: 'ASSET', nature: 'DEBIT', isMovement: false, description: 'Recursos controlados por la empresa' },
  { code: '1.1', name: 'Activos Corrientes', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1' },
  { code: '1.1.01', name: 'Efectivo y Equivalentes de Efectivo', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.1' },
  { code: '1.1.01.01', name: 'Caja General', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Bancos tipo efectivo', parentCode: '1.1.01', role: 'CASH' },
  { code: '1.1.01.02', name: 'Caja Chica', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Bancos tipo efectivo', parentCode: '1.1.01' },
  { code: '1.1.01.03', name: 'Banco BHD León C/C', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Bancos tipo bancos', parentCode: '1.1.01', role: 'BANK' },
  { code: '1.1.01.04', name: 'Banco Popular C/C', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Bancos tipo bancos', parentCode: '1.1.01' },
  { code: '1.1.01.05', name: 'Banco de Reservas C/C', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Bancos tipo bancos', parentCode: '1.1.01' },
  { code: '1.1.02', name: 'Cuentas por Cobrar', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.1' },
  { code: '1.1.02.01', name: 'Clientes', type: 'ASSET', nature: 'DEBIT', isMovement: true, accountUse: 'Cuentas por cobrar', parentCode: '1.1.02', role: 'AR' },
  { code: '1.1.02.02', name: 'Deterioro Acumulado de Cuentas por Cobrar', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.1.02' },
  { code: '1.1.02.03', name: 'CxC a Empleados y Accionistas', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.02' },
  { code: '1.1.02.04', name: 'Anticipos a Proveedores', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.02' },
  { code: '1.1.03', name: 'Inventarios', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.1' },
  { code: '1.1.03.01', name: 'Inventario de Mercancías', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.03', role: 'INVENTORY' },
  { code: '1.1.03.02', name: 'Mercancía en Tránsito', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.03' },
  { code: '1.1.04', name: 'Impuestos Pagados por Anticipado', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.1' },
  { code: '1.1.04.01', name: 'ITBIS a Favor', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.04', role: 'ITBIS_PAID' },
  { code: '1.1.04.02', name: 'ISR Pagado por Anticipado', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.04' },
  { code: '1.1.04.03', name: 'Retenciones del ITBIS Recibidas', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.04' },
  { code: '1.1.05', name: 'Otros Activos Corrientes', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.1' },
  { code: '1.1.05.01', name: 'Gastos Pagados por Anticipado', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.05' },
  { code: '1.1.05.02', name: 'Depósitos en Garantía C/P', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.1.05' },
  { code: '1.2', name: 'Activos No Corrientes', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1' },
  { code: '1.2.01', name: 'Propiedad, Planta y Equipo', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.2' },
  { code: '1.2.01.01', name: 'Terrenos', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.02', name: 'Edificios y Construcciones', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.03', name: 'Mejoras a Propiedades Arrendadas', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.04', name: 'Mobiliario y Equipo de Oficina', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.05', name: 'Equipo de Cómputo y Tecnología', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.06', name: 'Vehículos y Equipos de Transporte', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.07', name: 'Dep. Acumulada – Edificios', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.08', name: 'Dep. Acumulada – Mejoras', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.09', name: 'Dep. Acumulada – Mobiliario', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.10', name: 'Dep. Acumulada – Cómputo', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.01.11', name: 'Dep. Acumulada – Vehículos', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.01' },
  { code: '1.2.02', name: 'Activos Intangibles', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.2' },
  { code: '1.2.02.01', name: 'Licencias y Software', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.02' },
  { code: '1.2.02.02', name: 'Marcas y Patentes', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.02' },
  { code: '1.2.02.03', name: 'Amortización Acumulada – Intangibles', type: 'ASSET', nature: 'CREDIT', isMovement: true, parentCode: '1.2.02' },
  { code: '1.2.03', name: 'Otros Activos No Corrientes', type: 'ASSET', nature: 'DEBIT', isMovement: false, parentCode: '1.2' },
  { code: '1.2.03.01', name: 'Inversiones a Largo Plazo', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.03' },
  { code: '1.2.03.02', name: 'Depósitos en Garantía L/P', type: 'ASSET', nature: 'DEBIT', isMovement: true, parentCode: '1.2.03' },
  // ── 2 PASIVOS ──
  { code: '2', name: 'Pasivos', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, description: 'Obligaciones de la empresa con terceros' },
  { code: '2.1', name: 'Pasivos Corrientes', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2' },
  { code: '2.1.01', name: 'Cuentas por Pagar Comerciales', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2.1' },
  { code: '2.1.01.01', name: 'Proveedores', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, accountUse: 'Cuentas por pagar', parentCode: '2.1.01', role: 'AP' },
  { code: '2.1.01.02', name: 'Anticipos Recibidos de Clientes', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.01' },
  { code: '2.1.01.03', name: 'Cuentas por Pagar Diversas', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.01' },
  { code: '2.1.02', name: 'Impuestos y Retenciones por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2.1' },
  { code: '2.1.02.01', name: 'ITBIS por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02', role: 'ITBIS_PAYABLE' },
  { code: '2.1.02.02', name: 'ISR Retenido a Empleados por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02' },
  { code: '2.1.02.03', name: 'ISR Retenido a Proveedores por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02' },
  { code: '2.1.02.04', name: 'ITBIS Retenido por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02' },
  { code: '2.1.02.05', name: 'ISR de la Empresa por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02' },
  { code: '2.1.02.06', name: 'Otros Impuestos por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.02' },
  { code: '2.1.03', name: 'Nóminas y Beneficios Laborales por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2.1' },
  { code: '2.1.03.01', name: 'Sueldos y Salarios por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.03' },
  { code: '2.1.03.02', name: 'AFP por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.03' },
  { code: '2.1.03.03', name: 'ARS por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.03' },
  { code: '2.1.03.04', name: 'Infotep por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.03' },
  { code: '2.1.03.05', name: 'Prestaciones Laborales por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.03' },
  { code: '2.1.04', name: 'Financiamientos a Corto Plazo', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2.1' },
  { code: '2.1.04.01', name: 'Préstamos Bancarios C/P', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.04' },
  { code: '2.1.04.02', name: 'Tarjetas de Crédito por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.04' },
  { code: '2.1.04.03', name: 'Líneas de Crédito Bancarias', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.1.04' },
  { code: '2.2', name: 'Pasivos No Corrientes', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2' },
  { code: '2.2.01', name: 'Préstamos a Largo Plazo', type: 'LIABILITY', nature: 'CREDIT', isMovement: false, parentCode: '2.2' },
  { code: '2.2.01.01', name: 'Préstamos Bancarios L/P', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.2.01' },
  { code: '2.2.01.02', name: 'Hipotecas por Pagar', type: 'LIABILITY', nature: 'CREDIT', isMovement: true, parentCode: '2.2.01' },
  // ── 3 PATRIMONIO ──
  { code: '3', name: 'Patrimonio', type: 'EQUITY', nature: 'CREDIT', isMovement: false, description: 'Interés residual de los propietarios' },
  { code: '3.1', name: 'Capital Social', type: 'EQUITY', nature: 'CREDIT', isMovement: false, parentCode: '3' },
  { code: '3.1.01', name: 'Capital Aportado', type: 'EQUITY', nature: 'CREDIT', isMovement: true, parentCode: '3.1', role: 'EQUITY' },
  { code: '3.2', name: 'Reservas', type: 'EQUITY', nature: 'CREDIT', isMovement: false, parentCode: '3' },
  { code: '3.2.01', name: 'Reserva Legal', type: 'EQUITY', nature: 'CREDIT', isMovement: true, parentCode: '3.2' },
  { code: '3.2.02', name: 'Otras Reservas', type: 'EQUITY', nature: 'CREDIT', isMovement: true, parentCode: '3.2' },
  { code: '3.3', name: 'Resultados Acumulados', type: 'EQUITY', nature: 'CREDIT', isMovement: false, parentCode: '3' },
  { code: '3.3.01', name: 'Utilidades Acumuladas', type: 'EQUITY', nature: 'CREDIT', isMovement: true, parentCode: '3.3' },
  { code: '3.3.02', name: 'Pérdidas Acumuladas', type: 'EQUITY', nature: 'DEBIT', isMovement: true, parentCode: '3.3' },
  { code: '3.3.03', name: 'Utilidad del Ejercicio', type: 'EQUITY', nature: 'CREDIT', isMovement: true, parentCode: '3.3' },
  // ── 4 INGRESOS ──
  { code: '4', name: 'Ingresos', type: 'INCOME', nature: 'CREDIT', isMovement: false, description: 'Incrementos de beneficios económicos durante el período' },
  { code: '4.1', name: 'Ingresos Operacionales', type: 'INCOME', nature: 'CREDIT', isMovement: false, parentCode: '4' },
  { code: '4.1.01', name: 'Ventas de Mercancías y Servicios', type: 'INCOME', nature: 'CREDIT', isMovement: false, parentCode: '4.1' },
  { code: '4.1.01.01', name: 'Ventas de Mercancías', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.1.01', role: 'SALES_INCOME' },
  { code: '4.1.01.02', name: 'Ventas de Servicios', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.1.01' },
  { code: '4.1.01.03', name: 'Devoluciones y Descuentos en Ventas', type: 'INCOME', nature: 'DEBIT', isMovement: true, parentCode: '4.1.01' },
  { code: '4.2', name: 'Otros Ingresos', type: 'INCOME', nature: 'CREDIT', isMovement: false, parentCode: '4' },
  { code: '4.2.01', name: 'Ingresos No Operacionales', type: 'INCOME', nature: 'CREDIT', isMovement: false, parentCode: '4.2' },
  { code: '4.2.01.01', name: 'Ingresos Financieros', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.2.01' },
  { code: '4.2.01.02', name: 'Ganancia en Venta de Activos', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.2.01' },
  { code: '4.2.01.03', name: 'Ingresos por Arrendamientos', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.2.01' },
  { code: '4.2.01.04', name: 'Otros Ingresos Extraordinarios', type: 'INCOME', nature: 'CREDIT', isMovement: true, parentCode: '4.2.01' },
  // ── 5 COSTOS Y GASTOS ──
  { code: '5', name: 'Costos y Gastos', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, description: 'Decrementos de beneficios económicos durante el período' },
  { code: '5.1', name: 'Costo de Ventas', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.1.01', name: 'Costo de Mercancías', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.1' },
  { code: '5.1.01.01', name: 'Costo de Mercancías Vendidas', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.1.01', role: 'COGS' },
  { code: '5.1.01.02', name: 'Devoluciones en Compras', type: 'EXPENSE', nature: 'CREDIT', isMovement: true, parentCode: '5.1.01' },
  { code: '5.2', name: 'Gastos de Personal', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.2.01', name: 'Sueldos y Beneficios', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.2' },
  { code: '5.2.01.01', name: 'Sueldos y Salarios Administrativos', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01', role: 'EXPENSE' },
  { code: '5.2.01.02', name: 'Sueldos y Salarios de Ventas', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.03', name: 'Horas Extras', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.04', name: 'Bonificaciones', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.05', name: 'Comisiones a Empleados', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.06', name: 'AFP (Aporte Empleador)', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.07', name: 'ARS (Aporte Empleador)', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.08', name: 'Infotep', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.2.01.09', name: 'Preaviso y Cesantía', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.2.01' },
  { code: '5.3', name: 'Gastos de Ventas y Distribución', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.3.01', name: 'Gastos Comerciales', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.3' },
  { code: '5.3.01.01', name: 'Publicidad y Mercadeo', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.3.01' },
  { code: '5.3.01.02', name: 'Comisiones a Vendedores Externos', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.3.01' },
  { code: '5.3.01.03', name: 'Flete y Transporte de Ventas', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.3.01' },
  { code: '5.3.01.04', name: 'Gastos de Representación', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.3.01' },
  { code: '5.3.01.05', name: 'Empaques y Materiales', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.3.01' },
  { code: '5.4', name: 'Gastos Generales de Administración', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.4.01', name: 'Gastos Operativos', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.4' },
  { code: '5.4.01.01', name: 'Alquiler de Local', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.02', name: 'Energía Eléctrica', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.03', name: 'Agua y Alcantarillado', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.04', name: 'Teléfono e Internet', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.05', name: 'Combustible y Lubricantes', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.06', name: 'Mantenimiento y Reparaciones', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.07', name: 'Papelería y Útiles de Oficina', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.08', name: 'Seguridad y Vigilancia', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.09', name: 'Gastos de Limpieza', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.4.01.10', name: 'Gastos Varios y Menores', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.4.01' },
  { code: '5.5', name: 'Gastos de Seguros', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.5.01', name: 'Seguros', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.5' },
  { code: '5.5.01.01', name: 'Seguro de Propiedades', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.5.01' },
  { code: '5.5.01.02', name: 'Seguro de Vehículos', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.5.01' },
  { code: '5.5.01.03', name: 'Seguro Médico (Empresa)', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.5.01' },
  { code: '5.5.01.04', name: 'Seguro de Responsabilidad Civil', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.5.01' },
  { code: '5.6', name: 'Gastos de Activos Fijos y Amortizaciones', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.6.01', name: 'Depreciaciones y Amortizaciones', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.6' },
  { code: '5.6.01.01', name: 'Depreciación del Período', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.6.01' },
  { code: '5.6.01.02', name: 'Amortización del Período', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.6.01' },
  { code: '5.7', name: 'Gastos Financieros', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.7.01', name: 'Costos Financieros', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.7' },
  { code: '5.7.01.01', name: 'Intereses y Comisiones Bancarias', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.7.01' },
  { code: '5.7.01.02', name: 'Pérdida en Diferencial Cambiario', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.7.01' },
  { code: '5.7.01.03', name: 'Otros Gastos Financieros', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.7.01' },
  { code: '5.8', name: 'Gastos Extraordinarios', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5' },
  { code: '5.8.01', name: 'Gastos No Recurrentes', type: 'EXPENSE', nature: 'DEBIT', isMovement: false, parentCode: '5.8' },
  { code: '5.8.01.01', name: 'Pérdida en Venta de Activos', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.8.01' },
  { code: '5.8.01.02', name: 'Multas y Recargos Fiscales', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.8.01' },
  { code: '5.8.01.03', name: 'Otros Gastos Extraordinarios', type: 'EXPENSE', nature: 'DEBIT', isMovement: true, parentCode: '5.8.01' },
];

/** Sugiere categoría DGII 606/607 según tipo y nombre de la cuenta. */
function getDgiiMappingForEntry(a: CoaEntry): { report606Cat?: string; report606Type?: string; report607Cat?: string } | null {
  if (!a.isMovement) return null;
  const n = a.name.toLowerCase();
  if (a.type === 'INCOME') {
    if (n.includes('financiero') || n.includes('interes')) return { report607Cat: 'Ingresos financieros' };
    if (n.includes('arrendamiento')) return { report607Cat: 'Ingresos por arrendamientos' };
    if (n.includes('activo') && (n.includes('venta') || n.includes('ganancia'))) return { report607Cat: 'Ingresos por ventas de activos depreciables' };
    if (n.includes('extraordinario')) return { report607Cat: 'Ingresos extraordinarios' };
    if (n.includes('otro') || n.includes('otros')) return { report607Cat: 'Otros ingresos' };
    if (n.includes('devolucion') || n.includes('devolución') || n.includes('descuento')) return null;
    return { report607Cat: 'Ingresos por operaciones (No financieras)' };
  }
  if (a.type === 'EXPENSE') {
    if (a.role === 'COGS') return { report606Cat: 'Compras y gastos que hacen parte del costo de venta', report606Type: 'Bienes' };
    if (n.includes('devolucion') || n.includes('devolución')) return null;
    if (n.includes('sueldo') || n.includes('salario') || n.includes('afp') || n.includes('ars') || n.includes('infotep') || n.includes('hora extra') || n.includes('bonificacion') || n.includes('cesantia') || n.includes('preaviso'))
      return { report606Cat: 'Gastos de personal', report606Type: 'Servicio' };
    if (n.includes('alquiler') || n.includes('arrendamiento')) return { report606Cat: 'Arrendamientos', report606Type: 'Servicio' };
    if (n.includes('seguro')) return { report606Cat: 'Gastos de seguro', report606Type: 'Servicio' };
    if (n.includes('financiero') || n.includes('interes') || n.includes('cambiario') || n.includes('comision bancaria')) return { report606Cat: 'Gastos financieros', report606Type: 'Servicio' };
    if (n.includes('depreciacion') || n.includes('depreciación') || n.includes('amortizacion') || n.includes('amortización')) return { report606Cat: 'Gastos de activos fijos', report606Type: 'Servicio' };
    if (n.includes('representacion') || n.includes('representación')) return { report606Cat: 'Gastos de representación', report606Type: 'Servicio' };
    if (n.includes('multa') || n.includes('recargo') || n.includes('extraordinario') || n.includes('perdida') || n.includes('pérdida')) return { report606Cat: 'Gastos extraordinarios', report606Type: 'Servicio' };
    if (n.includes('publicidad') || n.includes('mercadeo') || n.includes('flete') || n.includes('transporte') || n.includes('comision a vendedor') || n.includes('empaque')) return { report606Cat: 'Gastos por trabajo, suministros y servicios', report606Type: 'Servicio' };
    return { report606Cat: 'Otras deducciones admitidas', report606Type: 'Servicio' };
  }
  return null;
}

const ACCOUNT_IMPORT_FIELDS = [
  { value: 'code', label: 'Código' },
  { value: 'name', label: 'Nombre' },
  { value: 'type', label: 'Tipo (ASSET/LIABILITY/EQUITY/INCOME/EXPENSE)' },
];

const TYPE_ALIASES: Record<string, AccountType> = {
  activo: 'ASSET', asset: 'ASSET', activos: 'ASSET',
  pasivo: 'LIABILITY', liability: 'LIABILITY', pasivos: 'LIABILITY',
  capital: 'EQUITY', patrimonio: 'EQUITY', equity: 'EQUITY',
  ingreso: 'INCOME', ingresos: 'INCOME', income: 'INCOME',
  gasto: 'EXPENSE', gastos: 'EXPENSE', expense: 'EXPENSE', costo: 'EXPENSE',
};

interface JournalLineInput { accountId: string; debit?: number; credit?: number }

@Injectable()
export class LedgerService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ─────────────────────── Catálogo de cuentas ───────────────────────

  /** Siembra el catálogo por defecto + mapeo si el tenant aún no tiene cuentas. */
  async ensureDefaults(tenantId: string) {
    const count = await this.prisma.account.count({ where: { tenantId } });
    if (count > 0) return;
    // Create accounts in order (parents before children)
    const idByCode = new Map<string, string>();
    for (const a of DEFAULT_COA) {
      const parentId = a.parentCode ? (idByCode.get(a.parentCode) ?? null) : null;
      const acc = await this.prisma.account.create({
        data: {
          tenantId, code: a.code, name: a.name, type: a.type,
          nature: a.nature ?? 'DEBIT',
          isMovement: a.isMovement ?? false,
          description: a.description ?? null,
          accountUse: a.accountUse ?? null,
          parentId,
        },
      });
      idByCode.set(a.code, acc.id);
      if (a.role) {
        await this.prisma.accountMapping.create({ data: { tenantId, role: a.role, accountId: acc.id } });
      }
      const dgiiMap = getDgiiMappingForEntry(a);
      if (dgiiMap && Object.keys(dgiiMap).length > 0) {
        await this.prisma.dgiiAccountMapping.create({ data: { tenantId, accountId: acc.id, ...dgiiMap } });
      }
    }
  }

  async listAccounts(tenantId: string) {
    await this.ensureDefaults(tenantId);
    return this.prisma.account.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
      include: { initialBalance: true },
    });
  }

  /** Importa el plan de cuentas estándar sin borrar cuentas existentes.
   *  Agrega solo las cuentas cuyo código no exista aún en el tenant. */
  async importStandardCoa(tenantId: string) {
    const existing = await this.prisma.account.findMany({ where: { tenantId }, select: { id: true, code: true } });
    const existingCodes = new Map(existing.map((e) => [e.code, e.id]));

    // First pass: build idByCode using existing + new
    const idByCode = new Map<string, string>(existingCodes);
    let created = 0;

    for (const a of DEFAULT_COA) {
      if (existingCodes.has(a.code)) continue; // already exists
      const parentId = a.parentCode ? (idByCode.get(a.parentCode) ?? null) : null;
      const acc = await this.prisma.account.create({
        data: {
          tenantId, code: a.code, name: a.name, type: a.type,
          nature: a.nature ?? 'DEBIT',
          isMovement: a.isMovement ?? false,
          description: a.description ?? null,
          accountUse: a.accountUse ?? null,
          parentId,
        },
      });
      idByCode.set(a.code, acc.id);
      if (a.role) {
        const existing = await this.prisma.accountMapping.findFirst({ where: { tenantId, role: a.role } });
        if (!existing) {
          await this.prisma.accountMapping.create({ data: { tenantId, role: a.role, accountId: acc.id } });
        }
      }
      const dgiiMap = getDgiiMappingForEntry(a);
      if (dgiiMap && Object.keys(dgiiMap).length > 0) {
        const hasDgii = await this.prisma.dgiiAccountMapping.findUnique({ where: { tenantId_accountId: { tenantId, accountId: acc.id } } });
        if (!hasDgii) {
          await this.prisma.dgiiAccountMapping.create({ data: { tenantId, accountId: acc.id, ...dgiiMap } });
        }
      }
      created++;
    }
    return { created, skipped: DEFAULT_COA.length - created };
  }

  async createAccount(tenantId: string, dto: {
    code: string; name: string; type: AccountType;
    nature?: string; isMovement?: boolean; description?: string; accountUse?: string;
    parentId?: string | null;
  }) {
    const code = dto.code?.trim();
    const name = dto.name?.trim();
    if (!code || !name) throw new BadRequestException('Código y nombre son obligatorios');
    if (!['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].includes(dto.type)) {
      throw new BadRequestException('Tipo de cuenta inválido');
    }
    const clash = await this.prisma.account.findFirst({ where: { tenantId, code } });
    if (clash) throw new ConflictException('Ya existe una cuenta con ese código');
    return this.prisma.account.create({
      data: {
        tenantId, code, name, type: dto.type,
        nature: dto.nature ?? 'DEBIT',
        isMovement: dto.isMovement ?? false,
        description: dto.description ?? null,
        accountUse: dto.accountUse ?? null,
        parentId: dto.parentId || null,
      },
    });
  }

  async updateAccount(tenantId: string, id: string, dto: {
    name?: string; active?: boolean; description?: string; accountUse?: string;
    nature?: string; isMovement?: boolean;
  }) {
    const acc = await this.prisma.account.findFirst({ where: { id, tenantId } });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');
    return this.prisma.account.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.description !== undefined ? { description: dto.description || null } : {}),
        ...(dto.accountUse !== undefined ? { accountUse: dto.accountUse || null } : {}),
        ...(dto.nature !== undefined ? { nature: dto.nature } : {}),
        ...(dto.isMovement !== undefined ? { isMovement: dto.isMovement } : {}),
      },
    });
  }

  // ─────────────────────── Saldos iniciales ───────────────────────

  async listInitialBalances(tenantId: string) {
    return this.prisma.initialBalance.findMany({
      where: { tenantId },
      include: { account: { select: { code: true, name: true, type: true, nature: true } } },
    });
  }

  async upsertInitialBalance(tenantId: string, accountId: string, amount: number, asOf: string) {
    const acc = await this.prisma.account.findFirst({ where: { id: accountId, tenantId } });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');
    return this.prisma.initialBalance.upsert({
      where: { accountId },
      update: { amount: D(amount), asOf: new Date(asOf), tenantId },
      create: { tenantId, accountId, amount: D(amount), asOf: new Date(asOf) },
    });
  }

  async deleteInitialBalance(tenantId: string, accountId: string) {
    const bal = await this.prisma.initialBalance.findFirst({ where: { accountId, tenantId } });
    if (!bal) throw new NotFoundException('Saldo inicial no encontrado');
    await this.prisma.initialBalance.delete({ where: { accountId } });
  }

  /** Mapeo rol → cuenta (para configurar el auto-posting). */
  async getMappings(tenantId: string) {
    await this.ensureDefaults(tenantId);
    return this.prisma.accountMapping.findMany({ where: { tenantId } });
  }

  async setMapping(tenantId: string, role: string, accountId: string) {
    const acc = await this.prisma.account.findFirst({ where: { id: accountId, tenantId } });
    if (!acc) throw new BadRequestException('Cuenta no válida');
    return this.prisma.accountMapping.upsert({
      where: { tenantId_role: { tenantId, role } },
      update: { accountId },
      create: { tenantId, role, accountId },
    });
  }

  // ─────────────────────── Importar catálogo ───────────────────────

  async parseAccountsFile(buffer: Buffer, filename: string) {
    const ext = (filename.split('.').pop() ?? '').toLowerCase();
    if (!['csv', 'txt', 'xlsx', 'xls'].includes(ext)) {
      throw new BadRequestException('Formato no soportado. Usa CSV o Excel (.xlsx).');
    }
    let rows = await readTabular(buffer, ext === 'xlsx' || ext === 'xls' ? 'xlsx' : 'csv');
    rows = rows.filter((r) => r.some((c) => (c ?? '').trim() !== ''));
    if (rows.length === 0) throw new BadRequestException('El archivo está vacío.');
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    rows = rows.map((r) => { const c = r.slice(0, width); while (c.length < width) c.push(''); return c; });
    const suggestedMapping = rows[0].map((h) => guessAccountField(h));
    return { source: ext, hasHeaderRow: true, rows: rows.slice(0, 500), totalRows: rows.length, suggestedMapping, fields: ACCOUNT_IMPORT_FIELDS };
  }

  async commitAccountsImport(tenantId: string, dto: { rows: string[][]; mapping: string[]; hasHeaderRow?: boolean }) {
    const mapping = dto.mapping ?? [];
    const colOf = (f: string) => mapping.findIndex((m) => m === f);
    if (colOf('code') < 0 || colOf('name') < 0) throw new BadRequestException('Mapea al menos Código y Nombre.');
    let dataRows = dto.rows ?? [];
    if (dto.hasHeaderRow) dataRows = dataRows.slice(1);
    const get = (row: string[], f: string) => { const i = colOf(f); return i >= 0 ? (row[i] ?? '').trim() : ''; };

    const existing = await this.prisma.account.findMany({ where: { tenantId }, select: { code: true } });
    const existingCodes = new Set(existing.map((e) => e.code));
    let created = 0, skipped = 0;
    const errors: { row: number; code: string; reason: string }[] = [];
    for (let i = 0; i < dataRows.length; i++) {
      const code = get(dataRows[i], 'code');
      const name = get(dataRows[i], 'name');
      if (!code || !name) { skipped++; continue; }
      if (existingCodes.has(code)) { skipped++; continue; }
      const type = normalizeType(get(dataRows[i], 'type'));
      if (!type) { errors.push({ row: i + 1, code, reason: 'Tipo inválido' }); continue; }
      try {
        await this.prisma.account.create({ data: { tenantId, code, name, type } });
        existingCodes.add(code);
        created++;
      } catch (e) { errors.push({ row: i + 1, code, reason: e instanceof Error ? e.message : 'Error' }); }
    }
    return { created, skipped, errorCount: errors.length, errors: errors.slice(0, 50) };
  }

  // ─────────────────────── Asientos de diario ───────────────────────

  private async assertPeriodOpen(tenantId: string, date: Date) {
    const period = await this.prisma.accountingPeriod.findUnique({
      where: { tenantId_year_month: { tenantId, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 } },
    });
    if (period && period.status !== 'OPEN') {
      throw new ConflictException(`El período ${period.year}-${String(period.month).padStart(2, '0')} está cerrado`);
    }
  }

  async createManualEntry(
    tenantId: string,
    userId: string,
    dto: { date: string; memo?: string; lines: JournalLineInput[] },
    actor: AuditActor,
  ) {
    if (!dto.date) throw new BadRequestException('La fecha es obligatoria');
    const date = new Date(dto.date);
    if (isNaN(date.getTime())) throw new BadRequestException('Fecha inválida');
    await this.assertPeriodOpen(tenantId, date);

    const lines = (dto.lines ?? []).filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
    if (lines.length < 2) throw new BadRequestException('Un asiento necesita al menos 2 líneas');
    let totalDebit = D(0), totalCredit = D(0);
    for (const l of lines) {
      if ((l.debit ?? 0) > 0 && (l.credit ?? 0) > 0) {
        throw new BadRequestException('Cada línea es débito o crédito, no ambos');
      }
      totalDebit = totalDebit.add(l.debit ?? 0);
      totalCredit = totalCredit.add(l.credit ?? 0);
    }
    if (!totalDebit.equals(totalCredit)) {
      throw new BadRequestException(`El asiento no cuadra: débitos RD$ ${totalDebit.toFixed(2)} ≠ créditos RD$ ${totalCredit.toFixed(2)}`);
    }
    const accountIds = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await this.prisma.account.findMany({ where: { tenantId, id: { in: accountIds } }, select: { id: true } });
    if (accounts.length !== accountIds.length) throw new BadRequestException('Una línea referencia una cuenta inválida');

    const entry = await this.prisma.journalEntry.create({
      data: {
        tenantId, date, memo: dto.memo?.trim() || null,
        sourceType: JournalSourceType.MANUAL, createdById: userId,
        lines: { create: lines.map((l) => ({ accountId: l.accountId, debit: D(l.debit ?? 0), credit: D(l.credit ?? 0) })) },
      },
      include: { lines: { include: { account: { select: { code: true, name: true } } } } },
    });
    this.audit.log(actor, 'JOURNAL_ENTRY_CREATE', tenantId, { entryId: entry.id, total: totalDebit.toFixed(2) });
    return entry;
  }

  async listJournal(tenantId: string, from?: string, to?: string) {
    const where: Prisma.JournalEntryWhereInput = { tenantId };
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) { const e = new Date(to); e.setHours(23, 59, 59, 999); where.date.lte = e; }
    }
    return this.prisma.journalEntry.findMany({
      where,
      include: { lines: { include: { account: { select: { code: true, name: true, type: true } } } } },
      orderBy: { date: 'desc' },
      take: 500,
    });
  }

  /** Libro mayor de una cuenta con saldo corriente. */
  async ledgerForAccount(tenantId: string, accountId: string, from?: string, to?: string) {
    const account = await this.prisma.account.findFirst({ where: { id: accountId, tenantId } });
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    const where: Prisma.JournalLineWhereInput = { accountId, journalEntry: { tenantId } };
    if (from || to) {
      where.journalEntry = { tenantId, date: {} };
      const dr = where.journalEntry.date as Prisma.DateTimeFilter;
      if (from) dr.gte = new Date(from);
      if (to) { const e = new Date(to); e.setHours(23, 59, 59, 999); dr.lte = e; }
    }
    const lines = await this.prisma.journalLine.findMany({
      where,
      include: { journalEntry: { select: { id: true, date: true, memo: true, sourceType: true } } },
      orderBy: { journalEntry: { date: 'asc' } },
    });
    const normalDebit = account.type === 'ASSET' || account.type === 'EXPENSE';
    let running = D(0);
    const rows = lines.map((l) => {
      const debit = D(l.debit), credit = D(l.credit);
      running = normalDebit ? running.add(debit).sub(credit) : running.add(credit).sub(debit);
      return {
        entryId: l.journalEntry.id, date: l.journalEntry.date, memo: l.journalEntry.memo,
        sourceType: l.journalEntry.sourceType,
        debit: debit.toFixed(2), credit: credit.toFixed(2), balance: running.toFixed(2),
      };
    });
    return { account: { id: account.id, code: account.code, name: account.name, type: account.type }, rows, balance: running.toFixed(2) };
  }

  // ─────────────────────── Auto-posting (idempotente) ───────────────────────

  /**
   * Genera asientos automáticos para ventas y compras del rango que aún no los
   * tengan. Idempotente por (sourceType, sourceId): volver a correrlo no duplica.
   */
  async syncFromSources(tenantId: string, from: string, to: string, actor: AuditActor) {
    await this.ensureDefaults(tenantId);
    const mappings = await this.prisma.accountMapping.findMany({ where: { tenantId } });
    const acc = (role: string) => mappings.find((m) => m.role === role)?.accountId;
    const fromD = new Date(from); const toD = new Date(to); toD.setHours(23, 59, 59, 999);
    if (isNaN(fromD.getTime()) || isNaN(toD.getTime())) throw new BadRequestException('Rango de fechas inválido');

    const existing = await this.prisma.journalEntry.findMany({
      where: { tenantId, sourceType: { in: [JournalSourceType.SALE, JournalSourceType.PURCHASE, JournalSourceType.SUPPLIER_PAYMENT, JournalSourceType.CREDIT_PAYMENT] } },
      select: { sourceType: true, sourceId: true },
    });
    const done = new Set(existing.map((e) => `${e.sourceType}:${e.sourceId}`));
    let salesPosted = 0, purchasesPosted = 0, paymentsPosted = 0;
    const batch: Prisma.JournalEntryCreateManyInput[] = [];
    const lineBatch: Prisma.JournalLineCreateManyInput[] = [];
    const pushEntry = (date: Date, sourceType: JournalSourceType, sourceId: string, memo: string, lines: { accountId?: string; debit?: number; credit?: number }[]) => {
      const valid = lines.filter((l) => l.accountId && ((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0));
      if (valid.length < 2) return false;
      const id = cryptoRandom();
      batch.push({ id, tenantId, date, memo, sourceType, sourceId });
      for (const l of valid) lineBatch.push({ journalEntryId: id, accountId: l.accountId!, debit: D(l.debit ?? 0), credit: D(l.credit ?? 0) });
      return true;
    };

    // Ventas
    const sales = await this.prisma.sale.findMany({
      where: { tenantId, status: { not: 'VOIDED' }, createdAt: { gte: fromD, lte: toD } },
      include: { items: { select: { quantity: true, cost: true } }, creditSale: { select: { id: true } } },
    });
    for (const s of sales) {
      if (done.has(`SALE:${s.id}`)) continue;
      const total = s.total ?? 0;
      const itbis = s.itbis ?? 0;
      const income = total - itbis;
      const cogs = s.items.reduce((sum, it) => sum + (it.cost ?? 0) * it.quantity, 0);
      const debitAccount = s.creditSale ? acc('AR') : acc('CASH');
      const ok = pushEntry(s.createdAt, JournalSourceType.SALE, s.id, `Venta ${s.invoiceNumber ?? s.id.slice(0, 8)}`, [
        { accountId: debitAccount, debit: total },
        { accountId: acc('SALES_INCOME'), credit: income },
        { accountId: acc('ITBIS_PAYABLE'), credit: itbis },
        ...(cogs > 0 ? [{ accountId: acc('COGS'), debit: cogs }, { accountId: acc('INVENTORY'), credit: cogs }] : []),
      ]);
      if (ok) salesPosted++;
    }

    // Compras (facturas de proveedor)
    const purchases = await this.prisma.supplierInvoice.findMany({
      where: { tenantId, date: { gte: fromD, lte: toD } },
    });
    for (const p of purchases) {
      if (done.has(`PURCHASE:${p.id}`)) continue;
      const ok = pushEntry(p.date, JournalSourceType.PURCHASE, p.id, `Compra ${p.invoiceNumber}`, [
        { accountId: acc('INVENTORY'), debit: Number(p.subtotal) },
        { accountId: acc('ITBIS_PAID'), debit: Number(p.itbis) },
        { accountId: acc('AP'), credit: Number(p.total) },
      ]);
      if (ok) purchasesPosted++;
    }

    // Pagos a proveedores
    const supplierPays = await this.prisma.supplierPayment.findMany({ where: { tenantId, createdAt: { gte: fromD, lte: toD } } });
    for (const pay of supplierPays) {
      if (done.has(`SUPPLIER_PAYMENT:${pay.id}`)) continue;
      const cashAcc = pay.method === 'TRANSFER' ? acc('BANK') : acc('CASH');
      const ok = pushEntry(pay.createdAt, JournalSourceType.SUPPLIER_PAYMENT, pay.id, 'Pago a proveedor', [
        { accountId: acc('AP'), debit: Number(pay.amount) },
        { accountId: cashAcc, credit: Number(pay.amount) },
      ]);
      if (ok) paymentsPosted++;
    }

    // Abonos de clientes (crédito)
    const creditPays = await this.prisma.creditPayment.findMany({ where: { tenantId, createdAt: { gte: fromD, lte: toD } } });
    for (const pay of creditPays) {
      if (done.has(`CREDIT_PAYMENT:${pay.id}`)) continue;
      const cashAcc = pay.method === 'TRANSFER' ? acc('BANK') : acc('CASH');
      const ok = pushEntry(pay.createdAt, JournalSourceType.CREDIT_PAYMENT, pay.id, 'Abono de cliente', [
        { accountId: cashAcc, debit: Number(pay.amount) },
        { accountId: acc('AR'), credit: Number(pay.amount) },
      ]);
      if (ok) paymentsPosted++;
    }

    if (batch.length) {
      await this.prisma.$transaction([
        this.prisma.journalEntry.createMany({ data: batch }),
        this.prisma.journalLine.createMany({ data: lineBatch }),
      ]);
    }
    this.audit.log(actor, 'JOURNAL_SYNC', tenantId, { from, to, salesPosted, purchasesPosted, paymentsPosted });
    return { salesPosted, purchasesPosted, paymentsPosted, totalEntries: batch.length };
  }

  // ─────────────────────── Estados financieros ───────────────────────

  private async balancesByType(tenantId: string, from: Date | null, to: Date) {
    const where: Prisma.JournalLineWhereInput = { journalEntry: { tenantId, date: from ? { gte: from, lte: to } : { lte: to } } };
    const lines = await this.prisma.journalLine.findMany({
      where,
      select: { debit: true, credit: true, account: { select: { id: true, code: true, name: true, type: true } } },
    });
    const map = new Map<string, { code: string; name: string; type: AccountType; debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    for (const l of lines) {
      const a = l.account;
      const cur = map.get(a.id) ?? { code: a.code, name: a.name, type: a.type, debit: D(0), credit: D(0) };
      cur.debit = cur.debit.add(l.debit); cur.credit = cur.credit.add(l.credit);
      map.set(a.id, cur);
    }
    return map;
  }

  /** Estado de Resultados (ingresos − gastos) de un rango. */
  async incomeStatement(tenantId: string, from: string, to: string) {
    await this.ensureDefaults(tenantId);
    const toD = new Date(to); toD.setHours(23, 59, 59, 999);
    const map = await this.balancesByType(tenantId, new Date(from), toD);
    const income: { code: string; name: string; amount: string }[] = [];
    const expense: { code: string; name: string; amount: string }[] = [];
    let totalIncome = D(0), totalExpense = D(0);
    for (const a of map.values()) {
      if (a.type === 'INCOME') { const amt = a.credit.sub(a.debit); income.push({ code: a.code, name: a.name, amount: amt.toFixed(2) }); totalIncome = totalIncome.add(amt); }
      else if (a.type === 'EXPENSE') { const amt = a.debit.sub(a.credit); expense.push({ code: a.code, name: a.name, amount: amt.toFixed(2) }); totalExpense = totalExpense.add(amt); }
    }
    income.sort((x, y) => x.code.localeCompare(y.code));
    expense.sort((x, y) => x.code.localeCompare(y.code));
    return {
      from, to, income, expense,
      totalIncome: totalIncome.toFixed(2), totalExpense: totalExpense.toFixed(2),
      netIncome: totalIncome.sub(totalExpense).toFixed(2),
    };
  }

  /** Balance General a una fecha (acumulado desde el inicio). */
  async balanceSheet(tenantId: string, asOf: string) {
    await this.ensureDefaults(tenantId);
    const toD = new Date(asOf); toD.setHours(23, 59, 59, 999);
    const map = await this.balancesByType(tenantId, null, toD);
    const assets: { code: string; name: string; amount: string }[] = [];
    const liabilities: { code: string; name: string; amount: string }[] = [];
    const equity: { code: string; name: string; amount: string }[] = [];
    let totalAssets = D(0), totalLiab = D(0), totalEquity = D(0), totalIncome = D(0), totalExpense = D(0);
    for (const a of map.values()) {
      if (a.type === 'ASSET') { const amt = a.debit.sub(a.credit); assets.push({ code: a.code, name: a.name, amount: amt.toFixed(2) }); totalAssets = totalAssets.add(amt); }
      else if (a.type === 'LIABILITY') { const amt = a.credit.sub(a.debit); liabilities.push({ code: a.code, name: a.name, amount: amt.toFixed(2) }); totalLiab = totalLiab.add(amt); }
      else if (a.type === 'EQUITY') { const amt = a.credit.sub(a.debit); equity.push({ code: a.code, name: a.name, amount: amt.toFixed(2) }); totalEquity = totalEquity.add(amt); }
      else if (a.type === 'INCOME') totalIncome = totalIncome.add(a.credit.sub(a.debit));
      else if (a.type === 'EXPENSE') totalExpense = totalExpense.add(a.debit.sub(a.credit));
    }
    // Utilidad del ejercicio se suma al patrimonio para que el balance cuadre.
    const retained = totalIncome.sub(totalExpense);
    equity.push({ code: '3900', name: 'Utilidad del ejercicio', amount: retained.toFixed(2) });
    totalEquity = totalEquity.add(retained);
    [assets, liabilities, equity].forEach((g) => g.sort((x, y) => x.code.localeCompare(y.code)));
    return {
      asOf, assets, liabilities, equity,
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiab.toFixed(2),
      totalEquity: totalEquity.toFixed(2),
      balanced: totalAssets.sub(totalLiab.add(totalEquity)).abs().lte(D('0.01')),
    };
  }

  async exportAccounts(tenantId: string, format: 'csv' | 'xlsx'): Promise<Buffer> {
    const accounts = await this.listAccounts(tenantId);
    const rows = accounts.map((a) => ({ code: a.code, name: a.name, type: a.type }));
    return buildSpreadsheet(format, 'Catalogo', ACCOUNT_EXPORT_COLUMNS, rows);
  }
}

const ACCOUNT_EXPORT_COLUMNS: SheetColumn[] = [
  { header: 'Código', key: 'code', width: 14 },
  { header: 'Nombre', key: 'name', width: 40 },
  { header: 'Tipo', key: 'type', width: 14 },
];

function normalizeType(raw: string): AccountType | null {
  const t = (raw || '').trim().toLowerCase();
  if (['asset', 'liability', 'equity', 'income', 'expense'].includes(t)) return t.toUpperCase() as AccountType;
  return TYPE_ALIASES[t] ?? null;
}

function guessAccountField(header: string): string {
  const h = (header || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (h.includes('codigo') || h.includes('code') || h.includes('cuenta')) return 'code';
  if (h.includes('tipo') || h.includes('type') || h.includes('clase')) return 'type';
  if (h.includes('nombre') || h.includes('name') || h.includes('descrip')) return 'name';
  return '';
}

function cryptoRandom(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
}
