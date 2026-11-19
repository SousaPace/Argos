// Crop boxes of every piece, in pixels of its source image. Used once to build the layout editor's
// palette (public/editor/pieces/*.png + manifest.json). R1 = current plant render, R2 = new render.
export const R1 = "/mnt/c/Users/q6ujxs1/Downloads/Factory Blueprint with Added Bottom Machine.png";
export const R2 =
  "/tmp/claude-1000/-mnt-c-Users-q6ujxs1-works-dashboard/45a59c8d-e642-465b-bcd0-35d63611e176/images/26.jpg";
/** R2 is drawn smaller: its machines are ~48 px wide vs ~114 px in R1. Pieces from R2 are inserted ×2.37. */
export const R2_SCALE = 2.37;
export const PIECES = [
  // id, label, kind, source, [x0, y0, x1, y1]
  ["maquina", "Máquina die cast", "machine", "R1", [178, 48, 292, 142]],
  ["toolroom", "Tool room + soldadura láser", "area", "R1", [76, 186, 430, 278]],
  ["fusion-central", "Fusión central (grande)", "area", "R1", [58, 274, 212, 616]],
  ["fusion-central-2", "Fusión central (chica)", "area", "R1", [46, 640, 190, 758]],
  ["lab-fusion", "Lab fusión", "area", "R1", [188, 640, 298, 758]],
  ["oficinas", "Oficinas (2)", "area", "R1", [472, 188, 596, 306]],
  ["banos", "Baños", "area", "R1", [594, 188, 730, 306]],
  ["inventario", "Inventario", "area", "R1", [726, 188, 964, 306]],
  ["lab-ingenieria", "Lab ingeniería", "area", "R1", [960, 188, 1088, 306]],
  ["racks", "Racks", "area", "R1", [1084, 188, 1222, 370]],
  ["vibrado", "Vibrado", "area", "R1", [1042, 366, 1172, 454]],
  ["almacen-cuarentena", "Almacén + cuarentena", "area", "R1", [1050, 778, 1240, 950]],
  ["almacen", "Almacén", "area", "R1", [872, 994, 1052, 1094]],
  ["cuarentena", "Cuarentena (Q)", "area", "R1", [872, 628, 1010, 742]],
  ["entrada", "Entrada", "door", "R1", [886, 0, 948, 70]],
  ["salida", "Salida", "door", "R1", [1270, 366, 1394, 438]],
  ["granalla", "Granalla", "area", "R2", [32, 106, 129, 192]],
  ["mesas-zinc", "Mesas acabado zinc", "area", "R2", [31, 338, 125, 470]],
  ["zinc", "Zinc", "area", "R2", [28, 470, 125, 722]],
  ["mesas-cnc", "Mesas + CNC", "area", "R2", [148, 114, 280, 199]],
  ["oficina-2", "Oficina", "area", "R2", [285, 114, 487, 177]],
  ["celda-cnc-3", "Celda CNC (3)", "area", "R2", [150, 203, 280, 281]],
  ["celda-cnc-7", "Celda CNC larga (7)", "area", "R2", [150, 388, 572, 467]],
  ["almacen-azul", "Almacén (azul)", "area", "R2", [474, 46, 530, 102]],
  ["inspeccion", "Inspección recibo", "area", "R2", [486, 46, 574, 187]],
  ["embarques", "Embarques", "area", "R2", [596, 42, 702, 187]],
  ["camion", "Camión", "vehicle", "R2", [706, 40, 740, 160]],
  ["almacen-verde", "Almacén (verde)", "area", "R2", [596, 186, 647, 277]],
  ["oficinas-azul", "Oficinas (azul)", "area", "R2", [650, 186, 704, 287]],
  ["mantenimiento", "Mantenimiento", "area", "R2", [616, 285, 714, 355]],
  ["fixtures", "Fixtures", "area", "R2", [616, 355, 714, 432]],
  ["oficina-3", "Oficina (chica)", "area", "R2", [616, 430, 714, 470]],
  ["almacen-grande", "Almacén grande", "area", "R2", [146, 472, 714, 730]],
  ["maquina-chica", "Máquina (render 2)", "machine", "R2", [164, 48, 216, 94]],
];

/**
 * High-resolution models the user sent (2026-10-30), transparent PNGs. id, label, kind, file,
 * crop [x0, y0, x1, y1] or null (whole image, transparent margins trimmed), default WIDTH in layout
 * units (height follows the image's proportions; a render machine is 114 × 94).
 */
const D = "/mnt/c/Users/q6ujxs1/Downloads/";
export const MODELS = [
  ["m-cuarentena", "Cuarentena (cerco rojo)", "area", D + "c6639ea2-2972-4816-84ae-6f965f131ace.png", null, 200],
  ["m-racks-largo", "Racks largos", "area", D + "6b31456f-14e8-4d10-96c0-9c554c488478.png", null, 400],
  ["m-rack-corto", "Rack corto", "area", D + "baed9be9-44e9-4978-9a1d-655d6fed39f0.png", null, 220],
  // the checkerboard is painted, not transparent: keep only the racks and the aisle between them
  ["m-racks-pasillo", "Racks con pasillo", "area", D + "aa5e3100-2a7c-4bba-9c4b-bc2c5dc92165.png", [236, 22, 1540, 868], 300],
  ["m-diecast", "Máquina die cast (HD)", "machine", D + "1538d593-117d-4646-ae23-062ad1cee872.png", null, 200],
  ["m-embarque", "Embarque / recibo (andenes)", "area", D + "ebacf9cf-c78c-46c3-b48a-bd886103f45c.png", null, 360],
  ["m-celda-4", "Celda de 4 máquinas", "area", D + "39a65ec7-7a90-419c-ad8a-4e951ba8206b.png", null, 360],
  ["m-mesas", "Área de mesas / ensamble", "area", D + "5bfb1d75-8895-4bd2-b01d-3d222faf7694.png", null, 360],
  ["m-taller", "Taller / mantenimiento", "area", D + "870ff957-4193-4030-ab0b-26617a8b811c.png", null, 360],
  ["m-mesa-piezas", "Mesa con piezas", "prop", D + "a68459a7-0535-4958-99bf-38ab97728ae4.png", null, 90],
  ["m-estacion", "Estación de trabajo", "prop", D + "f39e3d77-45ee-4680-8365-a146dc85efe6.png", null, 90],
  ["m-celda-transportador", "Celda con transportador", "area", D + "27fd37ee-54c3-4c0a-a42a-da77f8363ce6.png", null, 360],
  ["m-cnc", "Máquina CNC", "machine", D + "704fdc6e-2291-4514-a252-9b4c9824c6f9.png", null, 120],
  ["m-cuarentena-chica", "Cuarentena chica", "area", D + "24833c69-dc3f-418e-97c5-024350b661d4.png", [155, 45, 920, 465], 180],
  ["m-oficina-chica", "Oficina individual (2)", "area", D + "24833c69-dc3f-418e-97c5-024350b661d4.png", [990, 100, 1374, 440], 100],
  ["m-sala-juntas", "Oficinas / sala de juntas", "area", D + "24833c69-dc3f-418e-97c5-024350b661d4.png", [88, 522, 1450, 914], 320],
  ["m-oficina", "Oficina individual", "area", D + "9efe05db-7ee2-402f-a3b1-ec5027364a24.png", null, 110],
  // crops drop the red/black smudges left above and below the racks by the background removal
  ["m-rack-malla", "Rack con malla (vacío)", "area", D + "7c8f54be-c810-43e2-9f4e-81947e721b8f.png", [20, 226, 1234, 1032], 220],
  ["m-rack-cargado", "Rack con malla (cargado)", "area", D + "62a4bc1b-a3d8-46f0-8ae5-20119112310b.png", [80, 12, 1696, 872], 260],
  // crops keep the fenced cell and drop the painted yellow glow / red smudges around it
  ["m-prensa", "Prensa troqueladora (con rollo)", "area", D + "b2ebb2a3-ff82-4150-8ce5-465885331890.png", [140, 122, 1396, 900], 200],
  ["m-dcm-zinc", "Máquina die cast zinc (con reja)", "machine", D + "44461d7e-0a18-434c-8750-5ede22efcacb.png", [36, 56, 1740, 822], 260],
  ["m-carga-montacargas", "Área de carga de montacargas", "area", D + "7a3f4916-bc3a-45f8-a9c6-3d4dc8ec22c1.png", [64, 64, 1388, 1034], 200],
  // one box / pallet ≈ one rack position (a row of 4 racks = 880 wide, 30 positions per side)
  ["m-caja-vacia", "Caja (vacía)", "prop", D + "93d02591-c99f-4985-9f72-9bdeca2da342.png", null, 30],
  ["m-caja-piezas", "Caja con piezas", "prop", D + "882b8cb3-5644-4103-93ca-a45e874d020b.png", null, 30],
  ["m-tarima", "Tarima de madera", "prop", D + "062540f0-5939-4fd8-a3bb-c07f204d816e.png", null, 30],
  ["m-caja-carton", "Caja de cartón", "prop", D + "d39e9eab-f860-4936-93ae-b1f91104af7e.png", [28, 145, 1230, 1114], 30],
];
