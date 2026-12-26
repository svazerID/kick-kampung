# Kick Kampung

Sepak bola jalanan 3 lawan 3 di browser — Three.js, satu halaman, tanpa build step.

## Jalanin

```bash
python3 -m http.server 8124
# buka http://127.0.0.1:8124/index.html
```

## Kontrol

| Tombol | Aksi |
|---|---|
| W A S D | gerak |
| Shift | lari kencang |
| Spasi | tembak (tahan buat tenaga) · tanpa bola: sliding |
| J | oper · ganti pemain |
| K | umpan lambung |
| L | gocek (isi GAYA) |
| P / Esc | jeda |
| M | mute |
| Enter | mulai / main lagi |

## Angka gerak

Diambil dari tabel tuning Tarkam (tarkam.awtian.com), bukan kira-kira:

- kecepatan `5.6`, sprint `7.3`, akselerasi `42`, dribble `0.88`
- sliding `9.5` selama `0.4s`, pemulihan `0.35s`
- bola: gravitasi `18`, bounce `0.6`, gesekan `3.2`, tangkap `16`
- tembak `13–23` m/s, charge `0.7s`, lambung `1.2–5.6`, super `1.18×`
- lapangan: `halfLen 15`, `goalHalf 1.7`, `goalHeight 1.9`, `ballR 0.2`
- animasi: lebar langkah `0.95 + 0.29 × kecepatan`, kamera `fov 36`, `18.5` di belakang

Tidak ada aset, model, suara, atau kode yang disalin dari sumber; model karakter dan
lingkungan dibangun prosedural dari geometri Three.js.

## Hook uji

`window.__kick` menyediakan `start()`, `step(seconds)`, `drive({...})`, `clearDrive()`,
`snapCam()`, dan `state()` supaya game bisa diuji tanpa mata (lihat `browser-game-clones`).
`?lowfx=1` mematikan bayangan + antialias untuk Chrome software-rendered.
