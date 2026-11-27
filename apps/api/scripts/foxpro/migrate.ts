/**
 * Motor de migración desde el sistema viejo (Visual FoxPro) → Automatos.
 *
 * Lee las tablas .DBF directo (sin FoxPro) y carga Productos y Clientes (con su
 * balance de cuentas por cobrar) en un tenant de Automatos. Es idempotente:
 * volver a correrlo actualiza en vez de duplicar.
 *
 * Uso (desde apps/api):
 *   DATABASE_URL=... npx ts-node scripts/foxpro/migrate.ts --dir ../../migration-foxpro [opciones]
 *
 * Opciones:
 *   --dir <ruta>         Carpeta con los .DBF (default ../../migration-foxpro)
 *   --tenant <id>        Tenant destino. Sin esto, lista los tenants y sale.
 *   --dry-run            Solo analiza y previsualiza; NO toca la base de datos.
 *   --products           Migra solo productos.
 *   --customers          Migra solo clientes.
 *                        (sin --products/--customers migra ambos)
 *   --all                Incluye inactivos (por defecto solo STATUS = 'S').
 *   --limit <n>          Procesa como máximo n registros por tabla (para pruebas).
 *   --stock-field <f>    Campo de existencia a usar (default PROD_EXIST).
 */
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { readDbfInfo, readDbfRows, S, NUM, DbfRow } from './dbf';

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string, def = ''): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

const DIR = opt('dir', join(__dirname, '../../../../migration-foxpro'));
const TENANT = opt('tenant');
const DRY = flag('dry-run');
const LIMIT = opt('limit') ? parseInt(opt('limit'), 10) : undefined;
const INCLUDE_INACTIVE = flag('all');
// El almacén principal guarda la existencia en PROD_EXIS2 (= PROD_ALMAC);
// PROD_EXIST viene vacío en estos datos.
const STOCK_FIELD = opt('stock-field', 'PROD_EXIS2');
const doProducts = flag('products') || (!flag('products') && !flag('customers'));
const doCustomers = flag('customers') || (!flag('products') && !flag('customers'));

const PRODUCTS_DBF = 'INV_PRODUCTOS.DBF';
const CUSTOMERS_DBF = 'CXC_CLIENTES.DBF';

let _prisma: PrismaClient | null = null;
function db(): PrismaClient {
  if (!_prisma) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL ?? 'postgresql://postgres:admin@localhost:5433/minimarket',
    });
    _prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  }
  return _prisma;
}

// ---------- helpers ----------
const round2 = (n: number) => Math.round(n * 100) / 100;
const looksLikeBarcode = (v: string) => /^\d{6,}$/.test(v);
const digits = (v: string) => v.replace(/\D/g, '');

function mapProduct(r: DbfRow) {
  const sku = S(r.PROD_CODIG);
  const refer = S(r.PROD_REFER);
  const taxed = S(r.PROD_ITBIS) === 'S';
  const price = round2(NUM(r.PROD_PRECI));
  const tax = taxed ? 18 : 0;
  const basePrice = taxed && price > 0 ? round2(price / 1.18) : price;
  const cost = round2(NUM(r.PROD_COSUL) || NUM(r.PROD_COSPR));
  const stock = Math.max(0, Math.round(NUM(r[STOCK_FIELD])));
  return {
    sku,
    legacyRefer: refer,
    barcode: looksLikeBarcode(refer) && refer !== sku ? refer : null,
    name: S(r.PROD_NOMBR) || `Producto ${sku}`,
    uom: S(r.PROD_UNIDA) || 'Unidad',
    basePrice,
    price,
    cost,
    taxPercentage: tax,
    stock,
    active: S(r.PROD_STATU) === 'S',
  };
}

function mapCustomer(r: DbfRow) {
  const code = S(r.CLIE_CODIG);
  const ced = digits(S(r.CLIE_CEDUL));
  let docType: 'RNC' | 'CEDULA' | 'NONE' = 'NONE';
  if (ced.length === 9) docType = 'RNC';
  else if (ced.length === 11) docType = 'CEDULA';
  const email = S(r.CLIE_MAIL);
  const address = [S(r.CLIE_DIREC), S(r.CLIE_CIUDA)].filter(Boolean).join(', ');
  return {
    legacyCode: code,
    name: S(r.CLIE_NOMBR),
    docType,
    docNumber: ced || null,
    phone: S(r.CLIE_TELEF) || S(r.CLIE_CELUL) || null,
    email: email.includes('@') ? email : null,
    address: address || null,
    creditLimit: round2(NUM(r.CLIE_LIMIT)),
    balance: round2(NUM(r.CLIE_BALAN)),
    active: S(r.CLIE_STATU) === 'S',
    notes: `[fox:${code}]`,
  };
}

// ---------- dry-run analysis ----------
function analyze() {
  if (doProducts) {
    const path = join(DIR, PRODUCTS_DBF);
    const info = readDbfInfo(path);
    let total = 0, active = 0, withBarcode = 0, withStock = 0, stockUnits = 0, priced = 0;
    const samples: ReturnType<typeof mapProduct>[] = [];
    for (const r of readDbfRows(path, { limit: LIMIT })) {
      const m = mapProduct(r);
      total++;
      if (m.active) active++;
      if (m.barcode) withBarcode++;
      if (m.stock > 0) { withStock++; stockUnits += m.stock; }
      if (m.price > 0) priced++;
      if (samples.length < 5) samples.push(m);
    }
    console.log(`\n📦 PRODUCTOS (${PRODUCTS_DBF}) — ${info.recordCount} registros en la tabla`);
    console.log(`   Leídos: ${total} | activos (STATUS=S): ${active} | con código de barra: ${withBarcode}`);
    console.log(`   Con precio: ${priced} | con existencia>0 (${STOCK_FIELD}): ${withStock} (${stockUnits} uds)`);
    console.log(`   Se migrarán: ${INCLUDE_INACTIVE ? total : active}`);
    console.log('   Muestra:');
    for (const m of samples) {
      console.log(`     • [${m.sku}] ${m.name.padEnd(28)} bc:${m.barcode ?? '—'} precio:${m.price} base:${m.basePrice} itbis:${m.taxPercentage}% costo:${m.cost} stock:${m.stock}`);
    }
  }
  if (doCustomers) {
    const path = join(DIR, CUSTOMERS_DBF);
    const info = readDbfInfo(path);
    let total = 0, active = 0, withBalance = 0, balanceSum = 0, withDoc = 0, withPhone = 0;
    const samples: ReturnType<typeof mapCustomer>[] = [];
    for (const r of readDbfRows(path, { limit: LIMIT })) {
      const m = mapCustomer(r);
      if (!m.name) continue;
      total++;
      if (m.active) active++;
      if (m.balance > 0) { withBalance++; balanceSum += m.balance; }
      if (m.docNumber) withDoc++;
      if (m.phone) withPhone++;
      if (samples.length < 5) samples.push(m);
    }
    console.log(`\n👥 CLIENTES (${CUSTOMERS_DBF}) — ${info.recordCount} registros en la tabla`);
    console.log(`   Con nombre: ${total} | activos: ${active} | con teléfono: ${withPhone} | con cédula/RNC: ${withDoc}`);
    console.log(`   Con balance pendiente (CxC): ${withBalance} → total por cobrar: RD$ ${balanceSum.toLocaleString('es-DO', { minimumFractionDigits: 2 })}`);
    console.log('   Muestra:');
    for (const m of samples) {
      console.log(`     • [${m.legacyCode}] ${m.name.padEnd(28)} ${m.docType} ${m.docNumber ?? ''} tel:${m.phone ?? '—'} límite:${m.creditLimit} balance:${m.balance}`);
    }
  }
  console.log('\n(Esto fue un --dry-run: no se tocó la base de datos.)');
}

// ---------- real import ----------
async function importProducts(tenantId: string) {
  const path = join(DIR, PRODUCTS_DBF);
  const rows: ReturnType<typeof mapProduct>[] = [];
  const seenBarcode = new Set<string>();
  for (const r of readDbfRows(path, { limit: LIMIT })) {
    const m = mapProduct(r);
    if (!INCLUDE_INACTIVE && !m.active) continue;
    if (!m.sku) continue;
    if (m.barcode) { // evita violar @@unique([barcode, tenantId]) por duplicados en origen
      if (seenBarcode.has(m.barcode)) m.barcode = null;
      else seenBarcode.add(m.barcode);
    }
    rows.push(m);
  }
  console.log(`\n📦 Importando ${rows.length} productos…`);
  let done = 0, failed = 0;
  const CHUNK = 50;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = rows.slice(i, i + CHUNK);
    await Promise.all(batch.map(async (m) => {
      try {
        await db().product.upsert({
          where: { sku_tenantId: { sku: m.sku, tenantId } },
          create: {
            tenantId, sku: m.sku, barcode: m.barcode, name: m.name, uom: m.uom,
            basePrice: m.basePrice, price: m.price, cost: m.cost,
            taxPercentage: m.taxPercentage, stock: m.stock,
          },
          update: {
            name: m.name, uom: m.uom, basePrice: m.basePrice, price: m.price,
            cost: m.cost, taxPercentage: m.taxPercentage, stock: m.stock,
            ...(m.barcode ? { barcode: m.barcode } : {}),
          },
        });
      } catch (e) { failed++; if (failed <= 5) console.warn(`   ⚠ ${m.sku} ${m.name}: ${(e as Error).message.split('\n')[0]}`); }
    }));
    done += batch.length;
    process.stdout.write(`\r   ${done}/${rows.length}`);
  }
  console.log(`\n   ✅ Productos listos (${done - failed} ok, ${failed} con error).`);
}

async function importCustomers(tenantId: string) {
  const path = join(DIR, CUSTOMERS_DBF);
  // Idempotencia: mapa de clientes existentes por su tag [fox:CODE] en notes.
  const existing = await db().customer.findMany({
    where: { tenantId, notes: { startsWith: '[fox:' } },
    select: { id: true, notes: true },
  });
  const byCode = new Map<string, string>();
  for (const c of existing) {
    const mm = c.notes?.match(/^\[fox:([^\]]+)\]/);
    if (mm) byCode.set(mm[1], c.id);
  }

  const rows: ReturnType<typeof mapCustomer>[] = [];
  for (const r of readDbfRows(path, { limit: LIMIT })) {
    const m = mapCustomer(r);
    if (!m.name) continue;
    if (!INCLUDE_INACTIVE && !m.active) continue;
    rows.push(m);
  }
  console.log(`\n👥 Importando ${rows.length} clientes…`);
  let created = 0, updated = 0, failed = 0;
  for (const m of rows) {
    const data = {
      name: m.name, docType: m.docType, docNumber: m.docNumber, phone: m.phone,
      email: m.email, address: m.address, creditLimit: m.creditLimit,
      balance: m.balance, isActive: m.active, notes: m.notes,
    };
    try {
      const id = byCode.get(m.legacyCode);
      if (id) { await db().customer.update({ where: { id }, data }); updated++; }
      else { await db().customer.create({ data: { tenantId, ...data } }); created++; }
    } catch (e) { failed++; if (failed <= 5) console.warn(`   ⚠ ${m.legacyCode} ${m.name}: ${(e as Error).message.split('\n')[0]}`); }
  }
  console.log(`   ✅ Clientes listos (${created} nuevos, ${updated} actualizados, ${failed} con error).`);
}

async function listTenants() {
  const tenants = await db().tenant.findMany({ select: { id: true, name: true } });
  console.log('\nTenants disponibles (usa --tenant <id>):');
  for (const t of tenants) console.log(`   ${t.id}  ${t.name}`);
}

// ---------- main ----------
async function main() {
  console.log(`\n🔄 Migración FoxPro → Automatos  |  carpeta: ${DIR}`);
  if (DRY) { analyze(); return; }
  if (!TENANT) { await listTenants(); console.log('\n⚠ Falta --tenant <id>. (O usa --dry-run para previsualizar sin base de datos.)'); return; }

  const t = await db().tenant.findUnique({ where: { id: TENANT }, select: { name: true } });
  if (!t) { console.error(`❌ No existe el tenant ${TENANT}`); await listTenants(); return; }
  console.log(`   Destino: ${t.name} (${TENANT})`);

  if (doProducts) await importProducts(TENANT);
  if (doCustomers) await importCustomers(TENANT);
  console.log('\n🎉 Migración completada.');
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => _prisma?.$disconnect());
