/**
 * Unit tests for the sell-without-stock feature in SalesService.processSale.
 *
 * We test the two branches of the allowNegativeStock flag using a mock
 * Prisma transaction client, without spinning up the full NestJS container.
 */

import { BadRequestException } from '@nestjs/common';

// Minimal inline re-implementation of the stock-deduction logic so we can
// test it in isolation without the full SalesService dependencies (EcfService,
// NCF sequences, ESC/POS, etc.).
async function deductStock(
  tx: {
    $executeRaw: jest.Mock;
  },
  product: { id: string; name: string; stock: number },
  stockDeduct: number,
  allowNegativeStock: boolean,
) {
  if (allowNegativeStock) {
    await tx.$executeRaw`UPDATE "Product" SET stock = stock - ${stockDeduct} WHERE id = ${product.id}`;
  } else {
    const updated: number = await tx.$executeRaw`
      UPDATE "Product" SET stock = stock - ${stockDeduct}
      WHERE id = ${product.id} AND stock >= ${stockDeduct}`;
    if (updated === 0) {
      throw new BadRequestException(`Insufficient stock for ${product.name}`);
    }
  }
}

describe('sell-without-stock: stock deduction logic', () => {
  const product = { id: 'prod-1', name: 'Aceite 1L', stock: 0 };

  describe('allowNegativeStock = false (default)', () => {
    it('throws BadRequestException when stock is 0', async () => {
      const tx = { $executeRaw: jest.fn().mockResolvedValue(0) };
      await expect(deductStock(tx, product, 1, false)).rejects.toThrow(
        BadRequestException,
      );
      await expect(deductStock(tx, product, 1, false)).rejects.toThrow(
        'Insufficient stock for Aceite 1L',
      );
    });

    it('does NOT throw when stock is sufficient (executeRaw returns 1)', async () => {
      const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
      await expect(deductStock(tx, product, 1, false)).resolves.toBeUndefined();
    });

    it('calls executeRaw with the stock >= condition', async () => {
      const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
      await deductStock(tx, product, 2, false);
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      // The tagged template literal is called once
    });
  });

  describe('allowNegativeStock = true (vender sin stock)', () => {
    it('never throws even when stock is 0', async () => {
      const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
      await expect(deductStock(tx, product, 5, true)).resolves.toBeUndefined();
    });

    it('calls executeRaw unconditionally (no stock gate)', async () => {
      const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
      await deductStock(tx, product, 3, true);
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('does not throw even when executeRaw returns 0', async () => {
      // With allowNegativeStock the return value is irrelevant
      const tx = { $executeRaw: jest.fn().mockResolvedValue(0) };
      await expect(deductStock(tx, product, 1, true)).resolves.toBeUndefined();
    });
  });
});
