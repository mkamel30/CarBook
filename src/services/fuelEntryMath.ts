/**
 * Authority model for the three pump numbers (liters, total, price).
 *
 * The two fields the user touched last are authoritative; the third is derived
 * from them and visibly marked as calculated. Editing a field never rewrites
 * either of the other two typed values — the previous behaviour silently
 * replaced typed liters with total/price (40 L became 37.303).
 */

export type FuelMoneyField = 'liters' | 'total' | 'price';

export interface FuelMoneyValues {
  liters: number;
  totalCost: number;
  pricePerLiter: number;
}

const ALL_FIELDS: FuelMoneyField[] = ['liters', 'total', 'price'];

export function nextEditOrder(order: FuelMoneyField[], edited: FuelMoneyField): FuelMoneyField[] {
  return [...order.filter((f) => f !== edited), edited].slice(-2);
}

export function derivedFuelField(order: FuelMoneyField[]): FuelMoneyField | null {
  if (order.length < 2) return null;
  return ALL_FIELDS.find((f) => !order.includes(f)) ?? null;
}

export function computeDerivedValue(field: FuelMoneyField, v: FuelMoneyValues): number | null {
  if (field === 'price') {
    return v.liters > 0 && v.totalCost > 0 ? Number((v.totalCost / v.liters).toFixed(2)) : null;
  }
  if (field === 'total') {
    return v.liters > 0 && v.pricePerLiter > 0 ? Number((v.liters * v.pricePerLiter).toFixed(2)) : null;
  }
  return v.totalCost > 0 && v.pricePerLiter > 0 ? Number((v.totalCost / v.pricePerLiter).toFixed(3)) : null;
}

export interface FuelEditResult {
  order: FuelMoneyField[];
  values: FuelMoneyValues;
  derivedField: FuelMoneyField | null;
}

/** Apply one user edit: store it, rotate authority, recompute only the derived field. */
export function resolveFuelEdit(
  order: FuelMoneyField[],
  values: FuelMoneyValues,
  edited: FuelMoneyField,
  value: number,
): FuelEditResult {
  const nextOrder = nextEditOrder(order, edited);
  const nextValues: FuelMoneyValues = { ...values };
  if (edited === 'liters') nextValues.liters = value;
  else if (edited === 'total') nextValues.totalCost = value;
  else nextValues.pricePerLiter = value;

  const derivedField = derivedFuelField(nextOrder);
  if (derivedField) {
    const computed = computeDerivedValue(derivedField, nextValues);
    if (computed !== null) {
      if (derivedField === 'liters') nextValues.liters = computed;
      else if (derivedField === 'total') nextValues.totalCost = computed;
      else nextValues.pricePerLiter = computed;
    }
  }
  return { order: nextOrder, values: nextValues, derivedField };
}