// Pengganti `actionFields`. Aslinya makro build-time yang mengisi atribut input
// (required, min, maxLength...). Di sini dikembalikan objek kosong: form tetap
// tampil, validasi tetap dilakukan server.
export function actionFields<_A = unknown>(): any {
  return new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) });
}
