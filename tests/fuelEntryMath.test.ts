import { describe, it, expect } from 'vitest';
import {
  nextEditOrder,
  derivedFuelField,
  computeDerivedValue,
  resolveFuelEdit,
  type FuelMoneyField,
} from '@/services/fuelEntryMath';

const V = { liters: 40, totalCost: 830, pricePerLiter: 22.25 };

describe('fuel money authority model', () => {
  it('keeps only the two most recent edits as authoritative', () => {
    let order: FuelMoneyField[] = ['price'];
    order = nextEditOrder(order, 'liters');
    expect(order).toEqual(['price', 'liters']);
    order = nextEditOrder(order, 'total');
    expect(order).toEqual(['liters', 'total']);
    order = nextEditOrder(order, 'liters');
    expect(order).toEqual(['total', 'liters']);
  });

  it('derives exactly the field outside the last two edits', () => {
    expect(derivedFuelField(['price'])).toBeNull();
    expect(derivedFuelField(['price', 'liters'])).toBe('total');
    expect(derivedFuelField(['liters', 'total'])).toBe('price');
    expect(derivedFuelField(['total', 'price'])).toBe('liters');
  });

  it('computes each derived field from the other two, with stable rounding', () => {
    expect(computeDerivedValue('total', V)).toBe(890);
    expect(computeDerivedValue('price', V)).toBe(20.75);
    expect(computeDerivedValue('liters', V)).toBe(37.303);
    expect(computeDerivedValue('price', { ...V, liters: 0 })).toBeNull();
    expect(computeDerivedValue('total', { ...V, pricePerLiter: 0 })).toBeNull();
    expect(computeDerivedValue('liters', { ...V, totalCost: 0 })).toBeNull();
  });

  it('typing total after liters never rewrites the typed liters', () => {
    const first = resolveFuelEdit(['price'], { liters: 0, totalCost: 0, pricePerLiter: 22.25 }, 'liters', 40);
    expect(first.values.liters).toBe(40);
    expect(first.values.totalCost).toBe(890);
    expect(first.derivedField).toBe('total');
    const second = resolveFuelEdit(first.order, first.values, 'total', 830);
    expect(second.values.liters).toBe(40);
    expect(second.values.totalCost).toBe(830);
    expect(second.values.pricePerLiter).toBe(20.75);
    expect(second.derivedField).toBe('price');
  });

  it('typing liters after a typed total never rewrites the total', () => {
    const first = resolveFuelEdit(['price'], { liters: 0, totalCost: 0, pricePerLiter: 22.25 }, 'total', 830);
    expect(first.values.liters).toBe(37.303);
    const second = resolveFuelEdit(first.order, first.values, 'liters', 40);
    expect(second.values.totalCost).toBe(830);
    expect(second.values.pricePerLiter).toBe(20.75);
  });

  it('editing the derived field promotes it and demotes the oldest authority', () => {
    const start = resolveFuelEdit(['liters', 'total'], V, 'price', 24);
    expect(start.order).toEqual(['total', 'price']);
    expect(start.derivedField).toBe('liters');
    expect(start.values.liters).toBe(34.583);
    expect(start.values.totalCost).toBe(830);
  });

  it('leaves values untouched when the derived field is not computable yet', () => {
    const r = resolveFuelEdit(['price'], { liters: 0, totalCost: 0, pricePerLiter: 22.25 }, 'liters', 0);
    expect(r.values.totalCost).toBe(0);
    expect(r.derivedField).toBe('total');
  });
});