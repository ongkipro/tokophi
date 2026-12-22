/**
 * Map a server-returned `registerStore` error message to the wizard step whose field(s)
 * caused it (`0` = Buat akun, `1` = Profil pemilik, `2` = Alamat penjemputan), or `null`
 * when the error is global (e.g. signup closed / rate limit).
 */
export function stepForRegisterError(error: string): 0 | 1 | 2 | null {
  if (/whatsapp|nama pemilik/i.test(error)) return 1;
  if (/alamat penjemputan|kode pos/i.test(error)) return 2;
  if (/email|kata sandi|nama toko|kode|semua kolom/i.test(error)) return 0;
  return null;
}
