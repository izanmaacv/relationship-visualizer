export const DEFAULT_DATA_FALLBACK = "izanmaacv/dataset-european-royalty";

export function resolveDefaultData(value: string | undefined): string {
  return value ?? DEFAULT_DATA_FALLBACK;
}

export const DEFAULT_DATA = resolveDefaultData(import.meta.env.VITE_DEFAULT_DATA);
