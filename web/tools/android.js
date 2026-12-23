/* WebIDE Developer Toolbox — Embedded Web Android Emulator (wasmdroid / LineageOS 24 on Wasm) */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});
  const WISP_STORAGE_KEY = 'webide.toolbox.android.wisp.v1';
  const MEM_STORAGE_KEY = 'webide.toolbox.android.mem.v1';
  const REALDEV_STORAGE_KEY = 'webide.toolbox.android.realdev.v1';
  const MEM_ALLOWED = new Set(['4096', '3072', '2048']);
  const MAX_CD_BYTES = 32 * 1024 * 1024;
  const ZIP_TD = new TextDecoder('utf-8', { fatal: false });

  const DEVICE_PRESETS = [
    // Google Pixel (2022-2026)
    { id: 'pixel10pro', group: 'Google Pixel', label: 'Google Pixel 10 Pro (Tensor G5)', brand: 'google', manufacturer: 'Google', model: 'Pixel 10 Pro', device: 'blazer', product: 'blazer', hardware: 'blazer', board: 'blazer', socManufacturer: 'Google', socModel: 'Tensor G5', cpuImplementer: '0x41', cpuPart: '0xd85', baseband: 'g5400q-250801-B-13401122', fingerprint: 'google/blazer/blazer:16/BP2A.250905.001/13481203:user/release-keys', securityPatch: '2025-09-05', serialPrefix: '59102GB', lcdDensity: 480 },
    { id: 'pixel9pro', group: 'Google Pixel', label: 'Google Pixel 9 Pro (Tensor G4)', brand: 'google', manufacturer: 'Google', model: 'Pixel 9 Pro', device: 'caiman', product: 'caiman', hardware: 'caiman', board: 'caiman', socManufacturer: 'Google', socModel: 'Tensor G4', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'g5400q-240912-241108-B-12622059', fingerprint: 'google/caiman/caiman:15/AP4A.250205.002/12821495:user/release-keys', securityPatch: '2025-02-05', serialPrefix: '48201FD', lcdDensity: 480 },
    { id: 'pixel8pro', group: 'Google Pixel', label: 'Google Pixel 8 Pro (Tensor G3)', brand: 'google', manufacturer: 'Google', model: 'Pixel 8 Pro', device: 'husky', product: 'husky', hardware: 'husky', board: 'husky', socManufacturer: 'Google', socModel: 'Tensor G3', cpuImplementer: '0x41', cpuPart: '0xd4e', baseband: 'g5300q-240522-240711-B-12083391', fingerprint: 'google/husky/husky:15/AP4A.250105.002/12701944:user/release-keys', securityPatch: '2025-01-05', serialPrefix: '37128FD', lcdDensity: 480 },
    { id: 'pixel7pro', group: 'Google Pixel', label: 'Google Pixel 7 Pro (Tensor G2)', brand: 'google', manufacturer: 'Google', model: 'Pixel 7 Pro', device: 'cheetah', product: 'cheetah', hardware: 'cheetah', board: 'cheetah', socManufacturer: 'Google', socModel: 'Tensor G2', cpuImplementer: '0x41', cpuPart: '0xd48', baseband: 'g5300q-231020-231201-B-11145020', fingerprint: 'google/cheetah/cheetah:14/AP2A.240905.003/12231197:user/release-keys', securityPatch: '2024-09-05', serialPrefix: '29184FD', lcdDensity: 420 },
    // Samsung Galaxy (2022-2026)
    { id: 's25ultra', group: 'Samsung Galaxy', label: 'Samsung Galaxy S25 Ultra (SD 8 Elite)', brand: 'samsung', manufacturer: 'samsung', model: 'SM-S938B', device: 'pa3q', product: 'pa3qxxx', hardware: 'qcom', board: 'sun', socManufacturer: 'QTI', socModel: 'SM8750', cpuImplementer: '0x51', cpuPart: '0x001', baseband: 'S938BXXU1AYA1', fingerprint: 'samsung/pa3qxxx/pa3q:15/AP3A.240905.015.A2/S938BXXU1AYA1:user/release-keys', securityPatch: '2025-02-01', serialPrefix: 'R5CY10B', lcdDensity: 450 },
    { id: 's24ultra', group: 'Samsung Galaxy', label: 'Samsung Galaxy S24 Ultra (SD 8 Gen 3)', brand: 'samsung', manufacturer: 'samsung', model: 'SM-S928B', device: 'e3q', product: 'e3qxxx', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'S928BXXU4AYB1', fingerprint: 'samsung/e3qxxx/e3q:15/AP3A.240905.015.A2/S928BXXU4AYB1:user/release-keys', securityPatch: '2025-02-01', serialPrefix: 'R5CX10A', lcdDensity: 450 },
    { id: 's23ultra', group: 'Samsung Galaxy', label: 'Samsung Galaxy S23 Ultra (SD 8 Gen 2)', brand: 'samsung', manufacturer: 'samsung', model: 'SM-S918B', device: 'dm3q', product: 'dm3qxxx', hardware: 'qcom', board: 'kalama', socManufacturer: 'QTI', socModel: 'SM8550', cpuImplementer: '0x41', cpuPart: '0xd4e', baseband: 'S918BXXU6CXH1', fingerprint: 'samsung/dm3qxxx/dm3q:14/UP1A.231005.007/S918BXXU6CXH1:user/release-keys', securityPatch: '2024-10-01', serialPrefix: 'R5CW21C', lcdDensity: 450 },
    { id: 'zfold6', group: 'Samsung Galaxy', label: 'Samsung Galaxy Z Fold6 (SD 8 Gen 3)', brand: 'samsung', manufacturer: 'samsung', model: 'SM-F956B', device: 'q6q', product: 'q6qxxx', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'F956BXXU1AXH1', fingerprint: 'samsung/q6qxxx/q6q:14/UP1A.231005.007/F956BXXU1AXH1:user/release-keys', securityPatch: '2024-11-01', serialPrefix: 'R3CX70D', lcdDensity: 420 },
    // Xiaomi / Redmi (2022-2026)
    { id: 'xiaomi15pro', group: 'Xiaomi / Redmi', label: 'Xiaomi 15 Pro (SD 8 Elite · CN)', brand: 'Xiaomi', manufacturer: 'Xiaomi', model: '24101PNB7C', device: 'haotian', product: 'haotian', hardware: 'qcom', board: 'sun', socManufacturer: 'QTI', socModel: 'SM8750', cpuImplementer: '0x51', cpuPart: '0x001', baseband: 'MPSS.DE.7.0-00824', fingerprint: 'Xiaomi/haotian/haotian:15/AQ3A.240812.002/OS2.0.102.0.VOBCNXM:user/release-keys', securityPatch: '2025-01-01', serialPrefix: '8F3A21C', lcdDensity: 480 },
    { id: 'xiaomi14ultra', group: 'Xiaomi / Redmi', label: 'Xiaomi 14 Ultra (SD 8 Gen 3 · CN)', brand: 'Xiaomi', manufacturer: 'Xiaomi', model: '24030PN60C', device: 'aurora', product: 'aurora', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'MPSS.DE.5.0-00412', fingerprint: 'Xiaomi/aurora/aurora:15/AQ3A.240627.003/OS2.0.6.0.VNACNXM:user/release-keys', securityPatch: '2024-12-01', serialPrefix: '7A4B92E', lcdDensity: 480 },
    { id: 'xiaomi13', group: 'Xiaomi / Redmi', label: 'Xiaomi 13 (SD 8 Gen 2 · CN)', brand: 'Xiaomi', manufacturer: 'Xiaomi', model: '2211133C', device: 'fuxi', product: 'fuxi', hardware: 'qcom', board: 'kalama', socManufacturer: 'QTI', socModel: 'SM8550', cpuImplementer: '0x41', cpuPart: '0xd4e', baseband: 'MPSS.DE.3.1.1-00280', fingerprint: 'Xiaomi/fuxi/fuxi:14/UKQ1.230804.001/OS1.0.12.0.UMCCNXM:user/release-keys', securityPatch: '2024-09-01', serialPrefix: '6C1E33A', lcdDensity: 440 },
    { id: 'redmik80pro', group: 'Xiaomi / Redmi', label: 'Redmi K80 Pro (SD 8 Elite · CN)', brand: 'Redmi', manufacturer: 'Xiaomi', model: '24122RKC7C', device: 'miro', product: 'miro', hardware: 'qcom', board: 'sun', socManufacturer: 'QTI', socModel: 'SM8750', cpuImplementer: '0x51', cpuPart: '0x001', baseband: 'MPSS.DE.7.0-00910', fingerprint: 'Redmi/miro/miro:15/AQ3A.240812.002/OS2.0.12.0.VOMCNXM:user/release-keys', securityPatch: '2025-01-01', serialPrefix: '9D2F18B', lcdDensity: 480 },
    { id: 'redminote14pro', group: 'Xiaomi / Redmi', label: 'Redmi Note 14 Pro (Dimensity 7300)', brand: 'Redmi', manufacturer: 'Xiaomi', model: '24090RA29C', device: 'malachite', product: 'malachite', hardware: 'mt6878', board: 'k6878v1_64', socManufacturer: 'Mediatek', socModel: 'MT6878', cpuImplementer: '0x41', cpuPart: '0xd46', baseband: 'MOLY.NR16.R1.MP5', fingerprint: 'Redmi/malachite/malachite:14/UP1A.231005.007/OS1.0.8.0.UOOCNXM:user/release-keys', securityPatch: '2024-11-01', serialPrefix: '5E8A12F', lcdDensity: 440 },
    // OPPO (2022-2026)
    { id: 'oppofindx8pro', group: 'OPPO', label: 'OPPO Find X8 Pro (Dimensity 9400 · CN)', brand: 'OPPO', manufacturer: 'OPPO', model: 'PKC110', device: 'OP5D3BL1', product: 'PKC110', hardware: 'mt6991', board: 'k6991v1_64', socManufacturer: 'Mediatek', socModel: 'MT6991', cpuImplementer: '0x41', cpuPart: '0xd85', baseband: 'MOLY.NR17.R1.TC8.PR1', fingerprint: 'OPPO/PKC110/OP5D3BL1:15/AP3A.240617.008/S.1b8c2a1-1:user/release-keys', securityPatch: '2025-01-05', serialPrefix: 'OPX8P01', lcdDensity: 480 },
    { id: 'oppofindx7ultra', group: 'OPPO', label: 'OPPO Find X7 Ultra (SD 8 Gen 3 · CN)', brand: 'OPPO', manufacturer: 'OPPO', model: 'PHY110', device: 'OP5951L1', product: 'PHY110', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'Q_V1_P14', fingerprint: 'OPPO/PHY110/OP5951L1:15/AP3A.240617.008/S.1a2f3e4-1:user/release-keys', securityPatch: '2024-12-05', serialPrefix: 'OPX7U02', lcdDensity: 480 },
    { id: 'opporeno13pro', group: 'OPPO', label: 'OPPO Reno 13 Pro (Dimensity 8350 · CN)', brand: 'OPPO', manufacturer: 'OPPO', model: 'PKK110', device: 'OP5CF9L1', product: 'PKK110', hardware: 'mt6897', board: 'k6897v1_64', socManufacturer: 'Mediatek', socModel: 'MT6897', cpuImplementer: '0x41', cpuPart: '0xd4d', baseband: 'MOLY.NR16.R1.TC8', fingerprint: 'OPPO/PKK110/OP5CF9L1:15/AP3A.240617.008/S.1a9e4c1-1:user/release-keys', securityPatch: '2025-01-05', serialPrefix: 'OPR13P3', lcdDensity: 440 },
    // vivo / iQOO (2022-2026)
    { id: 'vivox200pro', group: 'vivo / iQOO', label: 'vivo X200 Pro (Dimensity 9400 · CN)', brand: 'vivo', manufacturer: 'vivo', model: 'V2405A', device: 'PD2405', product: 'PD2405', hardware: 'mt6991', board: 'k6991v1_64', socManufacturer: 'Mediatek', socModel: 'MT6991', cpuImplementer: '0x41', cpuPart: '0xd85', baseband: 'MOLY.NR17.R1.TC8.PR1', fingerprint: 'vivo/PD2405/PD2405:15/AP3A.240905.015.A2/compiler01081520:user/release-keys', securityPatch: '2025-01-01', serialPrefix: '10CE4A9', lcdDensity: 480 },
    { id: 'vivox100ultra', group: 'vivo / iQOO', label: 'vivo X100 Ultra (SD 8 Gen 3 · CN)', brand: 'vivo', manufacturer: 'vivo', model: 'V2366GA', device: 'PD2366', product: 'PD2366', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'MPSS.DE.5.0-00391', fingerprint: 'vivo/PD2366/PD2366:15/AP3A.240905.015.A2/compiler12101100:user/release-keys', securityPatch: '2024-12-01', serialPrefix: '10BF2C4', lcdDensity: 480 },
    { id: 'iqoo13', group: 'vivo / iQOO', label: 'iQOO 13 (SD 8 Elite · CN)', brand: 'vivo', manufacturer: 'vivo', model: 'V2408A', device: 'PD2408', product: 'PD2408', hardware: 'qcom', board: 'sun', socManufacturer: 'QTI', socModel: 'SM8750', cpuImplementer: '0x51', cpuPart: '0x001', baseband: 'MPSS.DE.7.0-00851', fingerprint: 'vivo/PD2408/PD2408:15/AP3A.240905.015.A2/compiler01051900:user/release-keys', securityPatch: '2025-01-01', serialPrefix: '10DQ13A', lcdDensity: 480 },
    // OnePlus (2022-2026)
    { id: 'oneplus13', group: 'OnePlus', label: 'OnePlus 13 (SD 8 Elite)', brand: 'OnePlus', manufacturer: 'OnePlus', model: 'PJZ110', device: 'OP5D0DL1', product: 'PJZ110', hardware: 'qcom', board: 'sun', socManufacturer: 'QTI', socModel: 'SM8750', cpuImplementer: '0x51', cpuPart: '0x001', baseband: 'Q_V1_P14', fingerprint: 'OnePlus/PJZ110/OP5D0DL1:15/AP3A.240617.008/S.1a7d2c1-1:user/release-keys', securityPatch: '2025-01-05', serialPrefix: '9B4E7D2', lcdDensity: 480 },
    { id: 'oneplus12', group: 'OnePlus', label: 'OnePlus 12 (SD 8 Gen 3)', brand: 'OnePlus', manufacturer: 'OnePlus', model: 'PJD110', device: 'OP595DL1', product: 'PJD110', hardware: 'qcom', board: 'pineapple', socManufacturer: 'QTI', socModel: 'SM8650', cpuImplementer: '0x41', cpuPart: '0xd82', baseband: 'Q_V1_P14', fingerprint: 'OnePlus/PJD110/OP595DL1:15/AP3A.240617.008/S.1a5b9d2-1:user/release-keys', securityPatch: '2024-12-05', serialPrefix: '9B3C4E1', lcdDensity: 480 },
    { id: 'oneplus11', group: 'OnePlus', label: 'OnePlus 11 (SD 8 Gen 2)', brand: 'OnePlus', manufacturer: 'OnePlus', model: 'PHB110', device: 'OP591BL1', product: 'PHB110', hardware: 'qcom', board: 'kalama', socManufacturer: 'QTI', socModel: 'SM8550', cpuImplementer: '0x41', cpuPart: '0xd4e', baseband: 'Q_V1_P14', fingerprint: 'OnePlus/PHB110/OP591BL1:14/UKQ1.230924.001/S.1a1c3d4-1:user/release-keys', securityPatch: '2024-09-05', serialPrefix: '9B1A2F8', lcdDensity: 480 },
  ];

  const CARRIER_PRESETS = [
    { id: 'cmcc', label: '中国移动 (46000)', numeric: '46000', alpha: 'CMCC', iso: 'cn', tz: 'Asia/Shanghai', locale: 'zh-CN' },
    { id: 'cucc', label: '中国联通 (46001)', numeric: '46001', alpha: 'UNICOM', iso: 'cn', tz: 'Asia/Shanghai', locale: 'zh-CN' },
    { id: 'ctcc', label: '中国电信 (46003)', numeric: '46003', alpha: 'CHN-CT', iso: 'cn', tz: 'Asia/Shanghai', locale: 'zh-CN' },
    { id: 'tmobile', label: 'T-Mobile US (310260)', numeric: '310260', alpha: 'T-Mobile', iso: 'us', tz: 'America/Los_Angeles', locale: 'en-US' },
    { id: 'docomo', label: 'NTT DOCOMO (44010)', numeric: '44010', alpha: 'DOCOMO', iso: 'jp', tz: 'Asia/Tokyo', locale: 'ja-JP' },
  ];

  const GPS_PRESETS = [
    { id: 'beijing', label: '北京 (39.9042, 116.4074)', lat: 39.9042, lon: 116.4074 },
    { id: 'shanghai', label: '上海 (31.2304, 121.4737)', lat: 31.2304, lon: 121.4737 },
    { id: 'shenzhen', label: '深圳 (22.5431, 114.0579)', lat: 22.5431, lon: 114.0579 },
    { id: 'tokyo', label: '东京 (35.6762, 139.6503)', lat: 35.6762, lon: 139.6503 },
    { id: 'newyork', label: '纽约 (40.7128, -74.0060)', lat: 40.7128, lon: -74.0060 },
  ];

  const shQuote = (s) => "'" + String(s ?? '').replace(/'/g, "'\\''") + "'";
  const randHex = (n) => {
    const a = new Uint8Array(Math.ceil(n / 2));
    crypto.getRandomValues(a);
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, n);
  };
  const randSerial = (prefix) => (String(prefix || '48201FD') + randHex(6).toUpperCase()).replace(/[^A-Za-z0-9]/g, '').slice(0, 14);
  const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

  function bytesToBase64(u8) {
    let bin = '';
    for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    return btoa(bin);
  }

  function loadRealdevCfg() {
    const d0 = DEVICE_PRESETS[0];
    const def = {
      presetId: d0.id,
      carrierId: CARRIER_PRESETS[0].id,
      gpsId: GPS_PRESETS[2].id,
      customGps: '22.5431, 114.0579',
      serial: randSerial(d0.serialPrefix),
      androidId: randHex(16),
      batteryLevel: randInt(58, 82),
      batteryTemp: randInt(328, 355),
      batteryVolt: randInt(3940, 4120),
      optProps: true,
      optBattery: true,
      optBatteryDrift: true,
      optHideDebug: true,
      optCpuinfo: true,
      optGps: true,
      optSdcard: false,
      optAutoApply: true,
      optColdCmdline: false,
    };
    try {
      const raw = JSON.parse(localStorage.getItem(REALDEV_STORAGE_KEY) || '{}');
      if (raw && typeof raw === 'object') return { ...def, ...raw };
    } catch {}
    return def;
  }

  function saveRealdevCfg(cfg) {
    try { localStorage.setItem(REALDEV_STORAGE_KEY, JSON.stringify(cfg)); } catch {}
  }

  function buildRealdevApplyScript(cfg) {
    const dev = DEVICE_PRESETS.find(d => d.id === cfg.presetId) || DEVICE_PRESETS[0];
    const car = CARRIER_PRESETS.find(c => c.id === cfg.carrierId) || CARRIER_PRESETS[0];
    const gpsParts = String(cfg.customGps || '22.5431,114.0579').split(',').map(x => Number(x.trim()));
    const lat = Number.isFinite(gpsParts[0]) ? gpsParts[0] : 22.5431;
    const lon = Number.isFinite(gpsParts[1]) ? gpsParts[1] : 114.0579;
    const lines = [
      'set +e',
      'RP=""',
      'if [ -x /data/local/tmp/resetprop ]; then RP=/data/local/tmp/resetprop; elif command -v resetprop >/dev/null 2>&1; then RP=$(command -v resetprop); fi',
      'echo "[INFO] resetprop=${RP:-none (will use setprop + build.prop bind-mount fallback)}"',
      'apply_prop() {',
      '  k="$1"; v="$2"',
      '  if [ -n "$RP" ]; then "$RP" -n "$k" "$v" >/dev/null 2>&1 && return 0; fi',
      '  setprop "$k" "$v" >/dev/null 2>&1 || true',
      '}',
    ];

    if (cfg.optProps) {
      const props = [
        ['ro.product.brand', dev.brand],
        ['ro.product.manufacturer', dev.manufacturer],
        ['ro.product.model', dev.model],
        ['ro.product.device', dev.device],
        ['ro.product.name', dev.product],
        ['ro.product.system.brand', dev.brand],
        ['ro.product.system.manufacturer', dev.manufacturer],
        ['ro.product.system.model', dev.model],
        ['ro.product.vendor.brand', dev.brand],
        ['ro.product.vendor.manufacturer', dev.manufacturer],
        ['ro.product.vendor.model', dev.model],
        ['ro.build.fingerprint', dev.fingerprint],
        ['ro.system.build.fingerprint', dev.fingerprint],
        ['ro.vendor.build.fingerprint', dev.fingerprint],
        ['ro.bootimage.build.fingerprint', dev.fingerprint],
        ['ro.build.tags', 'release-keys'],
        ['ro.build.type', 'user'],
        ['ro.build.version.security_patch', dev.securityPatch],
        ['ro.debuggable', '0'],
        ['ro.secure', '1'],
        ['ro.hardware', dev.hardware],
        ['ro.boot.hardware', dev.hardware],
        ['ro.board.platform', dev.board],
        ['ro.soc.manufacturer', dev.socManufacturer],
        ['ro.soc.model', dev.socModel],
        ['ro.serialno', cfg.serial],
        ['ro.boot.serialno', cfg.serial],
        ['ro.boot.verifiedbootstate', 'green'],
        ['ro.boot.vbmeta.device_state', 'locked'],
        ['ro.boot.flash.locked', '1'],
        ['ro.kernel.qemu', '0'],
        ['ro.boot.qemu', '0'],
        ['gsm.version.baseband', dev.baseband],
        ['gsm.sim.operator.numeric', car.numeric],
        ['gsm.sim.operator.alpha', car.alpha],
        ['gsm.sim.operator.iso-country', car.iso],
        ['gsm.operator.numeric', car.numeric],
        ['gsm.operator.alpha', car.alpha],
        ['gsm.operator.iso-country', car.iso],
        ['gsm.sim.state', 'READY'],
        ['gsm.network.type', 'NR'],
        ['persist.sys.timezone', car.tz],
        ['persist.sys.locale', car.locale],
      ];
      for (const [k, v] of props) lines.push(`apply_prop ${shQuote(k)} ${shQuote(v)}`);
      lines.push(
        `echo "[PROPS] Applied ${props.length} props (${dev.model} / ${car.alpha})"`,
        `if [ -z "$RP" ] && [ -f /system/build.prop ]; then`,
        `  mkdir -p /data/local/tmp/rd && cp /system/build.prop /data/local/tmp/rd/build.prop 2>/dev/null`,
        `  for kv in "ro.product.model=${dev.model}" "ro.product.brand=${dev.brand}" "ro.product.manufacturer=${dev.manufacturer}" "ro.build.tags=release-keys" "ro.build.type=user" "ro.build.fingerprint=${dev.fingerprint}"; do`,
        `    k="\${kv%%=*}"; v="\${kv#*=}"`,
        `    sed -i "s|^$k=.*|$k=$v|" /data/local/tmp/rd/build.prop 2>/dev/null || true`,
        `  done`,
        `  mount --bind /data/local/tmp/rd/build.prop /system/build.prop >/dev/null 2>&1 && echo "[BIND] /system/build.prop bind-mounted" || echo "[WARN] /system/build.prop read-only; import arm64 resetprop to rewrite ro.*"`,
        `fi`,
      );
    }

    if (cfg.optBattery) {
      const lv = Math.max(12, Math.min(98, Number(cfg.batteryLevel) || 72));
      const tp = Math.max(250, Math.min(430, Number(cfg.batteryTemp) || 342));
      const vt = Math.max(3650, Math.min(4350, Number(cfg.batteryVolt) || 4040));
      lines.push(
        'dumpsys battery unplug >/dev/null 2>&1 || true',
        'dumpsys battery set ac 0 >/dev/null 2>&1 || true',
        'dumpsys battery set usb 0 >/dev/null 2>&1 || true',
        'dumpsys battery set wireless 0 >/dev/null 2>&1 || true',
        'dumpsys battery set status 3 >/dev/null 2>&1 || true',
        `dumpsys battery set level ${lv} >/dev/null 2>&1 || true`,
        `dumpsys battery set temp ${tp} >/dev/null 2>&1 || true`,
        `dumpsys battery set voltage ${vt} >/dev/null 2>&1 || true`,
        `echo "[BATTERY] discharging ${lv}% · ${(tp / 10).toFixed(1)}C · ${vt}mV"`,
      );
    }

    if (cfg.optHideDebug) {
      const aid = /^[0-9a-f]{16}$/i.test(cfg.androidId) ? cfg.androidId.toLowerCase() : randHex(16);
      lines.push(
        'settings put global adb_enabled 0 >/dev/null 2>&1 || true',
        'settings put global development_settings_enabled 0 >/dev/null 2>&1 || true',
        'settings put secure mock_location 0 >/dev/null 2>&1 || true',
        'settings put global stay_on_while_plugged_in 0 >/dev/null 2>&1 || true',
        `settings put secure android_id ${shQuote(aid)} >/dev/null 2>&1 || true`,
        `settings put global device_name ${shQuote(dev.model)} >/dev/null 2>&1 || true`,
        `settings put system screen_brightness ${randInt(95, 175)} >/dev/null 2>&1 || true`,
        `echo "[SETTINGS] adb=0, dev_opts=0, mock_loc=0, android_id=${aid}"`,
      );
    }

    if (cfg.optCpuinfo) {
      const cpuBlock = [
        `Processor\t: AArch64 Processor rev 1 (aarch64)`,
        ...Array.from({ length: 8 }, (_, idx) => [
          `processor\t: ${idx}`,
          `BogoMIPS\t: 38.40`,
          `Features\t: fp asimd evtstrm aes pmull sha1 sha2 crc32 atomics fphp asimdhp cpuid asimdrdm jscvt fcma lrcpc dcpop sha3 sm3 sm4 asimddp sha512`,
          `CPU implementer\t: ${dev.cpuImplementer}`,
          `CPU architecture: 8`,
          `CPU variant\t: 0x0`,
          `CPU part\t: ${dev.cpuPart}`,
          `CPU revision\t: 1`,
          '',
        ].join('\n')),
        `Hardware\t: ${dev.socManufacturer} ${dev.socModel}`,
      ].join('\n');
      const b64Cpu = bytesToBase64(new TextEncoder().encode(cpuBlock + '\n'));
      lines.push(
        'mkdir -p /data/local/tmp/rd',
        `printf '%s' ${shQuote(b64Cpu)} | base64 -d > /data/local/tmp/rd/cpuinfo`,
        'mount --bind /data/local/tmp/rd/cpuinfo /proc/cpuinfo >/dev/null 2>&1 && echo "[CPUINFO] /proc/cpuinfo bind-mounted (' + dev.socModel + ')" || echo "[WARN] /proc/cpuinfo bind-mount restricted by kernel"',
      );
    }

    if (cfg.optGps) {
      lines.push(
        'cmd location providers add-test-provider gps --requiresNetwork --requiresSatellite --supportsAltitude --supportsSpeed --supportsBearing --powerRequirement 2 --accuracy 1 >/dev/null 2>&1 || true',
        'cmd location providers set-test-provider-enabled gps true >/dev/null 2>&1 || true',
        `cmd location providers set-test-provider-location gps --location ${lat.toFixed(6)},${lon.toFixed(6)} --accuracy 6.5 >/dev/null 2>&1 || true`,
        `echo "[GPS] test provider set to ${lat.toFixed(4)}, ${lon.toFixed(4)}"`,
      );
    }

    if (cfg.optSdcard) {
      lines.push(
        'mkdir -p /sdcard/DCIM/Camera /sdcard/Pictures/Screenshots /sdcard/Download /sdcard/Documents',
        '[ -f /sdcard/Documents/welcome.txt ] || echo "Notes" > /sdcard/Documents/welcome.txt',
        'echo "[STORAGE] Seeded standard user folders"',
      );
    }

    lines.push('echo "[DONE] Real-device profile pass completed"');
    return lines.join('\n');
  }

  const RISK_AUDIT_SCRIPT = [
    'set +e',
    'kv() { printf "%s=%s\\n" "$1" "$(printf "%s" "$2" | tr "\\n\\r" "  ")"; }',
    'kv model "$(getprop ro.product.model)"',
    'kv manufacturer "$(getprop ro.product.manufacturer)"',
    'kv fingerprint "$(getprop ro.build.fingerprint)"',
    'kv tags "$(getprop ro.build.tags)"',
    'kv btype "$(getprop ro.build.type)"',
    'kv debuggable "$(getprop ro.debuggable)"',
    'kv vboot "$(getprop ro.boot.verifiedbootstate)"',
    'kv vbmeta "$(getprop ro.boot.vbmeta.device_state)"',
    'kv hw "$(getprop ro.hardware)|$(getprop ro.boot.hardware)"',
    'kv qemu "$(getprop ro.kernel.qemu)|$(getprop ro.boot.qemu)"',
    'kv selinux "$(getenforce 2>/dev/null || echo unknown)"',
    'kv adb "$(settings get global adb_enabled 2>/dev/null)"',
    'kv devopts "$(settings get global development_settings_enabled 2>/dev/null)"',
    'kv mockloc "$(settings get secure mock_location 2>/dev/null)"',
    'kv bat "$(dumpsys battery 2>/dev/null | grep -E "level:|status:|temperature:|AC powered:|USB powered:" | tr "\\n" ";")"',
    'kv sim "$(getprop gsm.sim.operator.numeric)|$(getprop gsm.sim.operator.alpha)|$(getprop gsm.sim.state)"',
    'kv cpu "$(grep -m1 -E "Hardware|model name" /proc/cpuinfo 2>/dev/null)"',
    'kv gpu "$(dumpsys SurfaceFlinger 2>/dev/null | grep -m1 -i "GLES:" || getprop ro.hardware.egl)"',
    'kv su "$(which su 2>/dev/null || echo none)|$( [ -x /data/local/tmp/resetprop ] && echo rp || echo norp )"',
    'kv aid "$(settings get secure android_id 2>/dev/null)"',
    'kv sdcard "$(ls /sdcard/DCIM/Camera 2>/dev/null | wc -l)|$(ls /sdcard/Documents 2>/dev/null | wc -l)"',
  ].join('\n');

  function parseAuditOutput(stdout) {
    const map = {};
    for (const line of String(stdout || '').split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) map[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    const items = [];
    const push = (id, name, val, status, tip) => items.push({ id, name, val: val || '(empty)', status, tip });

    const modelOk = map.model && !/sdk|emulator|generic|virtio|lineage|cuttlefish/i.test(`${map.model} ${map.fingerprint}`);
    push('model', '机型 / Fingerprint', `${map.model || '-'} · ${(map.fingerprint || '').slice(0, 42)}`, modelOk ? 'ok' : 'err',
      modelOk ? '已伪装为真机型号' : '仍暴露模拟器/Lineage 特征，建议导入 arm64 resetprop 并应用真机档案');

    const tagsOk = /release-keys/.test(map.tags || '') && map.btype === 'user' && map.debuggable === '0';
    push('tags', 'Build Tags / Type / Debuggable', `tags=${map.tags || '-'} type=${map.btype || '-'} dbg=${map.debuggable || '-'}`,
      tagsOk ? 'ok' : 'warn', tagsOk ? '符合量产 user/release-keys' : 'test-keys 或 userdebug 会被风控直接标记');

    const vbOk = map.vboot === 'green' && map.vbmeta === 'locked';
    push('vboot', 'Verified Boot / Locked', `state=${map.vboot || '-'} vbmeta=${map.vbmeta || '-'}`,
      vbOk ? 'ok' : 'warn', vbOk ? '已处于 locked/green 状态' : '勾选「冷启动伪装 cmdline」并以 3/4 GB 冷启动，或使用 resetprop 改写');

    const hwBad = /virtio|goldfish|ranchu|cuttlefish|vbox/i.test(map.hw || '') || /1/.test(map.qemu || '');
    push('hw', 'Hardware / QEMU 痕迹', `hw=${map.hw || '-'} qemu=${map.qemu || '-'}`,
      hwBad ? 'err' : 'ok', hwBad ? 'ro.hardware=virtio 或 qemu=1，需配合 resetprop / LSPosed AndroidFaker' : '未发现常见 QEMU 硬件标记');

    const selOk = /^enforcing$/i.test(map.selinux || '');
    push('selinux', 'SELinux 状态', map.selinux || 'unknown', selOk ? 'ok' : 'warn',
      selOk ? 'Enforcing 正常' : 'wasmdroid 内核默认 Permissive（切为 Enforcing 可能影响 Wasm 权限）');

    const dbgOk = map.adb === '0' && map.devopts === '0' && (map.mockloc === '0' || map.mockloc === 'null' || !map.mockloc);
    push('dbg', 'ADB / 开发者选项 / 模拟定位', `adb=${map.adb || '-'} dev=${map.devopts || '-'} mock=${map.mockloc || '-'}`,
      dbgOk ? 'ok' : 'warn', dbgOk ? '调试开关已全部隐藏' : '应用真机档案即可将 adb/dev/mock 置 0');

    const batOk = /status:\s*3/.test(map.bat || '') && /AC powered:\s*false/i.test(map.bat || '') && /USB powered:\s*false/i.test(map.bat || '');
    push('bat', '电池放电与温压仿真', (map.bat || '-').slice(0, 62), batOk ? 'ok' : 'warn',
      batOk ? '已模拟拔线放电 + 正常温压' : '默认满电/AC 供电易被识别为模拟器，开启电池仿真即可');

    const simOk = /^\d{5,6}\|[^|]+\|READY/i.test(map.sim || '');
    push('sim', 'SIM / 运营商信息', map.sim || '-', simOk ? 'ok' : 'warn',
      simOk ? '已写入运营商 MCC/MNC 与 READY 状态' : '应用真机档案可注入运营商与时区属性');

    const cpuOk = map.cpu && !/qemu|virtual|unkernel|wasmdroid/i.test(map.cpu);
    push('cpu', '/proc/cpuinfo SoC', map.cpu || '-', cpuOk ? 'ok' : 'warn',
      cpuOk ? 'SoC 特征接近真机' : '若内核禁止 /proc/cpuinfo bind-mount，需在用户态使用 LSPosed Hook');

    const gpuWarn = /virgl|swiftshader|llvmpipe|angle|subzero/i.test(map.gpu || '');
    push('gpu', 'OpenGL / GPU 渲染器', map.gpu || '-', gpuWarn ? 'warn' : 'ok',
      gpuWarn ? '浏览器 WebGL2 底层固定经由 Mesa virglrenderer，无法纯属性层消除' : '未暴露常见软渲染器');

    const rootPresent = !/^none\|/.test(map.su || '');
    push('root', 'Root / resetprop 暴露', map.su || '-', rootPresent ? 'warn' : 'ok',
      rootPresent ? '检测到 su / resetprop（用于风控测试属预期，测反 Root 时需隐藏）' : '无常见 su 二进制');

    const aidOk = /^[0-9a-f]{16}$/i.test(map.aid || '');
    push('aid', 'android_id & /sdcard 目录', `id=${map.aid || '-'} dcim/doc=${map.sdcard || '0|0'}`,
      aidOk ? 'ok' : 'warn', aidOk ? '已生成独立 16 位 android_id' : '点击「应用真机环境」生成随机 android_id');

    const score = Math.round(items.reduce((acc, it) => acc + (it.status === 'ok' ? 100 : it.status === 'warn' ? 50 : 0), 0) / items.length);
    return { score, items };
  }

  function isValidWispUrl(raw) {
    const s = String(raw || '').trim();
    if (!s || s === '0') return s;
    try {
      const u = new URL(s);
      return (u.protocol === 'ws:' || u.protocol === 'wss:') ? u.href : '';
    } catch { return ''; }
  }

  function findSigRev(u8, sig) {
    const b0 = sig & 0xff, b1 = (sig >>> 8) & 0xff, b2 = (sig >>> 16) & 0xff, b3 = (sig >>> 24) & 0xff;
    for (let i = u8.length - 4; i >= 0; i--) {
      if (u8[i] === b0 && u8[i + 1] === b1 && u8[i + 2] === b2 && u8[i + 3] === b3) return i;
    }
    return -1;
  }

  /**
   * Streaming ZIP Central Directory reader using File.slice() only.
   * Never loads the full APK/XAPK payload into memory.
   */
  async function readZipEntries(file) {
    const size = Number(file?.size || 0);
    if (size < 22) throw new Error('File too small to be a ZIP/APK package');

    const tailLen = Math.min(size, 65557);
    const tailStart = size - tailLen;
    const tailBuf = await file.slice(tailStart, size).arrayBuffer();
    const tailU8 = new Uint8Array(tailBuf);
    const tailDv = new DataView(tailBuf);

    let eocdPos = -1;
    for (let i = tailU8.length - 22; i >= 0; i--) {
      if (tailU8[i] === 0x50 && tailU8[i + 1] === 0x4b && tailU8[i + 2] === 0x05 && tailU8[i + 3] === 0x06) {
        const commentLen = tailDv.getUint16(i + 20, true);
        if (i + 22 + commentLen === tailU8.length) { eocdPos = i; break; }
      }
    }
    if (eocdPos < 0) eocdPos = findSigRev(tailU8, 0x06054b50);
    if (eocdPos < 0) throw new Error('ZIP End of Central Directory not found');

    let cdSize = tailDv.getUint32(eocdPos + 12, true);
    let cdOffset = tailDv.getUint32(eocdPos + 16, true);
    let totalEntries = tailDv.getUint16(eocdPos + 10, true);

    if (cdSize === 0xffffffff || cdOffset === 0xffffffff || totalEntries === 0xffff) {
      const locPos = eocdPos >= 20 ? eocdPos - 20 : findSigRev(tailU8.subarray(0, eocdPos), 0x07064b50);
      if (locPos >= 0 && tailDv.getUint32(locPos, true) === 0x07064b50) {
        const z64Off = Number(tailDv.getBigUint64(locPos + 8, true));
        if (z64Off >= 0 && z64Off + 56 <= size) {
          const z64Buf = await file.slice(z64Off, z64Off + 56).arrayBuffer();
          const z64Dv = new DataView(z64Buf);
          if (z64Dv.getUint32(0, true) === 0x06064b50) {
            totalEntries = Number(z64Dv.getBigUint64(32, true));
            cdSize = Number(z64Dv.getBigUint64(40, true));
            cdOffset = Number(z64Dv.getBigUint64(48, true));
          }
        }
      }
    }

    if (cdSize <= 0 || cdSize > MAX_CD_BYTES || cdOffset < 0 || cdOffset + cdSize > size) {
      throw new Error(`Invalid or oversized ZIP Central Directory (${cdSize} bytes)`);
    }

    const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
    const cdU8 = new Uint8Array(cdBuf);
    const cdDv = new DataView(cdBuf);
    const names = [];
    let pos = 0;
    while (pos + 46 <= cdU8.length) {
      if (cdDv.getUint32(pos, true) !== 0x02014b50) break;
      const fnLen = cdDv.getUint16(pos + 28, true);
      const exLen = cdDv.getUint16(pos + 30, true);
      const cmLen = cdDv.getUint16(pos + 32, true);
      if (pos + 46 + fnLen > cdU8.length) break;
      names.push(ZIP_TD.decode(cdU8.subarray(pos + 46, pos + 46 + fnLen)));
      pos += 46 + fnLen + exLen + cmLen;
    }
    return { entryCount: names.length || totalEntries, names };
  }

  function analyzePackage(fileName, fileSize, parsed) {
    const extMatch = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : 'apk';
    const abis = new Set();
    const apks = [];
    const obbs = [];
    let dexCount = 0;
    let hasManifest = false;

    for (const raw of parsed.names) {
      const name = raw.replace(/^\/+/, '');
      if (name === 'AndroidManifest.xml') hasManifest = true;
      if (/^classes\d*\.dex$/i.test(name)) dexCount++;
      const libMatch = name.match(/^lib\/([^/]+)\/[^/]+\.so$/i);
      if (libMatch) abis.add(libMatch[1]);
      if (/\.obb$/i.test(name)) obbs.push(name);
      if (/\.apk$/i.test(name)) {
        apks.push(name);
        if (/arm64[-_]?v8a/i.test(name)) abis.add('arm64-v8a');
        if (/armeabi[-_]?v7a/i.test(name)) abis.add('armeabi-v7a');
        if (/x86_64/i.test(name)) abis.add('x86_64');
        if (/(?:^|[^0-9_])x86(?:[^_]|$)/i.test(name) && !/x86_64/i.test(name)) abis.add('x86');
      }
    }

    const abiList = [...abis];
    const hasArm64 = abis.has('arm64-v8a');
    const isBundle = ext === 'apks' || ext === 'xapk' || ext === 'apkm' || apks.length > 0;
    let compat = 'unknown';
    if (hasArm64) compat = 'compatible';
    else if (!abiList.length && (hasManifest || dexCount > 0) && !isBundle) compat = 'pure-dex';
    else if (abiList.length > 0 && !hasArm64) compat = 'incompatible';

    return { fileName, fileSize, ext, isBundle, entryCount: parsed.entryCount, abiList, hasArm64, hasManifest, dexCount, apks, obbs, compat };
  }

  function detectBrowserInfo() {
    const ua = navigator.userAgent || '';
    const isIOS = /iP(hone|ad|od)/i.test(ua) || (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1);
    const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua);
    return { isIOS, isSafari };
  }

  function probeWebGL2() {
    const canvas = document.createElement('canvas');
    try {
      const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }) || canvas.getContext('webgl2');
      if (!gl) return { ok: false, renderer: '' };
      let renderer = '';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext?.();
      return { ok: true, renderer };
    } catch {
      return { ok: false, renderer: '' };
    }
  }

  M.android = async function (root, ctx) {
    const zh = ctx.isZh();
    const { el, copyText, formatBytes } = ctx;
    const browser = detectBrowserInfo();
    const ac = new AbortController();
    let alive = true;
    let activeFrame = null;
    let vmReady = false;
    let bridgeSeq = 0;
    const pendingBridge = new Map();
    let driftTimer = null;
    const rdCfg = loadRealdevCfg();

    const badge = (cls, txt) => el('span', 'tb-badge ' + cls, txt);

    // ---------- Top Compact Toolbar ----------
    const bar = el('div', 'tb-row');
    bar.style.flex = 'none';
    const vmBadge = badge('ok', zh ? 'Android 17 · LineageOS 24 (上限 4 GB)' : 'Android 17 · LineageOS 24 (Max 4 GB)');
    const netBadge = badge('', zh ? '网络检测中…' : 'Checking network…');
    const shellBadge = badge('', zh ? '○ 等待系统启动' : '○ Shell pending');
    const memSel = el('select', 'tb-sel');
    memSel.style.width = 'auto';
    memSel.style.height = '24px';
    memSel.style.fontSize = '11px';
    memSel.style.padding = '0 8px';
    memSel.title = zh ? '选择模拟器分配内存（4 GB / 3 GB 为冷启动，2 GB 为 2.6s 预置快照）' : 'Select guest RAM (4 GB / 3 GB fresh boot, 2 GB 2.6s pre-built snapshot)';
    let savedMem = '4096';
    try {
      const m = localStorage.getItem(MEM_STORAGE_KEY) || '';
      if (MEM_ALLOWED.has(m)) savedMem = m;
    } catch {}
    for (const [val, lbl] of [
      ['4096', zh ? '4 GB 内存 (冷启动 · 上限)' : '4 GB RAM (fresh boot)'],
      ['3072', zh ? '3 GB 内存 (冷启动)' : '3 GB RAM (fresh boot)'],
      ['2048', zh ? '2 GB 内存 (2.6s 预置快照)' : '2 GB RAM (2.6s snapshot)'],
    ]) {
      const o = el('option', '', lbl);
      o.value = val;
      o.selected = val === savedMem;
      memSel.append(o);
    }
    const rdBtn = el('button', 'tb-btn sec sm', zh ? '🛡 真机伪装 / 风控测试' : '🛡 Real-Device / Risk Lab');
    const camBtn = el('button', 'tb-btn sec sm', zh ? '📷 摄像头' : '📷 Camera');
    const apkBtn = el('button', 'tb-btn sec sm', zh ? '📦 APK 预检' : '📦 APK Check');
    const wispBtn = el('button', 'tb-btn sec sm', zh ? '🌐 Wisp 中继' : '🌐 Wisp Relay');
    const reloadBtn = el('button', 'tb-btn sec sm', zh ? '↻ 重载' : '↻ Reload');
    const fsBtn = el('button', 'tb-btn sec sm', zh ? '⛶ 全屏' : '⛶ Fullscreen');
    rdBtn.type = camBtn.type = apkBtn.type = wispBtn.type = reloadBtn.type = fsBtn.type = 'button';
    bar.append(vmBadge, netBadge, shellBadge, el('span', 'sp'), memSel, rdBtn, camBtn, apkBtn, wispBtn, reloadBtn, fsBtn);

    root.style.display = 'flex';
    root.style.flexDirection = 'column';
    root.style.gap = '8px';
    root.style.minHeight = '0';

    // ---------- Guest Root Shell Bridge (strict same-origin + source verified) ----------
    function sendWdBridge(cmd, payload = {}, timeoutMs = 25000) {
      if (!activeFrame?.contentWindow) return Promise.resolve({ ok: false, error: 'frame_not_mounted' });
      const id = ++bridgeSeq;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingBridge.delete(id);
          resolve({ ok: false, error: 'timeout' });
        }, timeoutMs + 2000);
        pendingBridge.set(id, { resolve, timer });
        activeFrame.contentWindow.postMessage({ __wdHost: 1, id, cmd, timeoutMs, ...payload }, location.origin);
      });
    }

    function setShellReady(ready) {
      vmReady = !!ready;
      shellBadge.className = 'tb-badge ' + (vmReady ? 'ok' : '');
      shellBadge.textContent = vmReady
        ? (zh ? '● VM Shell 就绪' : '● VM Shell Ready')
        : (zh ? '○ 等待系统启动' : '○ Shell pending');
    }

    const onBridgeMsg = (ev) => {
      if (ev.origin !== location.origin || !activeFrame || ev.source !== activeFrame.contentWindow) return;
      const m = ev.data;
      if (!m || m.__wdBridge !== 1) return;
      if (m.type === 'vmReady') {
        setShellReady(true);
        if (rdCfg.optAutoApply) {
          runApplyProfile(true);
        }
        return;
      }
      if (m.id && pendingBridge.has(m.id)) {
        const entry = pendingBridge.get(m.id);
        pendingBridge.delete(m.id);
        clearTimeout(entry.timer);
        entry.resolve(m);
      }
    };
    window.addEventListener('message', onBridgeMsg);
    ctx.onUnmount(() => {
      alive = false;
      ac.abort();
      clearInterval(driftTimer);
      stopAndroidCamera();
      window.removeEventListener('message', onBridgeMsg);
      for (const e of pendingBridge.values()) clearTimeout(e.timer);
      pendingBridge.clear();
    });

    // ---------- Collapsible 5-Tab Real-Device, Risk-Control & Camera Drawer ----------
    const rdDrawer = el('div', 'tb-card and-drawer');
    rdDrawer.hidden = true;
    rdDrawer.style.flex = 'none';
    const rdTabs = el('div', 'tb-tabs');
    const rdBody = el('div', 'tb-col');
    let rdTab = 'profile';
    let lastAudit = null;
    let lastApplyLog = '';
    let lastShellOut = '';
    let rpImportMsg = '';
    let camStream = null;
    let camFacing = 'user';
    let camDeviceId = '';
    let camDevices = [];
    let camMirror = true;
    let camStatus = '';
    let camPermState = '';
    let camLastPhoto = '';
    let camPushLog = '';
    let camVideoEl = null;

    function stopAndroidCamera() {
      if (camStream) {
        try { camStream.getTracks().forEach(t => t.stop()); } catch {}
        camStream = null;
      }
      if (camVideoEl) {
        try { camVideoEl.srcObject = null; } catch {}
      }
    }

    async function checkCameraPermissionHint() {
      try {
        if (!navigator.permissions?.query) return;
        const st = await navigator.permissions.query({ name: 'camera' });
        if (!alive) return;
        camPermState = st.state || '';
        if (rdTab === 'camera' && !rdDrawer.hidden) renderRdBody();
      } catch {}
    }

    async function startAndroidCamera() {
      stopAndroidCamera();
      if (!navigator.mediaDevices?.getUserMedia) {
        camStatus = zh
          ? '✕ 当前上下文不支持 getUserMedia（请使用 HTTPS 或 localhost 访问）'
          : '✕ getUserMedia unavailable (requires HTTPS or localhost)';
        if (rdTab === 'camera') renderRdBody();
        return;
      }
      camStatus = zh ? '正在请求浏览器摄像头权限…' : 'Requesting browser camera permission…';
      if (rdTab === 'camera') renderRdBody();
      try {
        const videoConstraint = camDeviceId
          ? { deviceId: { exact: camDeviceId } }
          : { facingMode: { ideal: camFacing } };
        const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
        if (!alive) { stream.getTracks().forEach(t => t.stop()); return; }
        camStream = stream;
        camPermState = 'granted';
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings?.() || {};
        if (settings.deviceId) camDeviceId = settings.deviceId;
        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          camDevices = all.filter(d => d.kind === 'videoinput');
        } catch {}
        camStatus = zh
          ? `● 摄像头已开启 (${track?.label || camFacing}${settings.width && settings.height ? ` · ${settings.width}×${settings.height}` : ''})`
          : `● Camera active (${track?.label || camFacing}${settings.width && settings.height ? ` · ${settings.width}×${settings.height}` : ''})`;
      } catch (err) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') camPermState = 'denied';
        camStatus = zh
          ? `✕ 无法开启摄像头: ${err?.message || name || '权限被拒绝或无可用设备'}`
          : `✕ Camera error: ${err?.message || name || 'Permission denied or no device'}`;
      }
      if (alive && rdTab === 'camera') renderRdBody();
    }

    const runApplyProfile = async (silent = false) => {
      if (!vmReady) {
        if (!silent) ctx.host?.toast?.(zh ? '请先在模拟器内启动 Android 直到出现主屏幕' : 'Wait until Android boots to home screen', 'warn');
        lastApplyLog = zh ? '[等待] VM Shell 尚未就绪（Android 启动完成后状态灯会变为绿色）' : '[WAIT] VM Shell not ready yet';
        if (rdTab === 'profile') renderRdBody();
        return;
      }
      lastApplyLog = zh ? '正在注入真机属性、电池状态、调试隐藏与安全环境…' : 'Applying real-device profile…';
      if (rdTab === 'profile') renderRdBody();
      const res = await sendWdBridge('exec', { script: buildRealdevApplyScript(rdCfg) }, 35000);
      lastApplyLog = res.ok
        ? `${res.stdout || ''}${res.stderr ? '\n[stderr]\n' + res.stderr : ''}`.trim() || 'OK'
        : `Failed: ${res.error || 'unknown'}`;
      if (!silent) ctx.host?.toast?.(res.ok ? (zh ? '真机环境已应用' : 'Real-device profile applied') : (zh ? '应用失败' : 'Apply failed'), res.ok ? 'info' : 'error');
      if (rdTab === 'profile') renderRdBody();
      startBatteryDrift();
    };

    const startBatteryDrift = () => {
      clearInterval(driftTimer);
      if (!rdCfg.optBattery || !rdCfg.optBatteryDrift) return;
      driftTimer = setInterval(() => {
        if (!alive || !vmReady) return;
        const lv = Math.max(15, Number(rdCfg.batteryLevel) - (Math.random() < 0.25 ? 1 : 0));
        rdCfg.batteryLevel = lv;
        const tp = Math.max(280, Math.min(390, Number(rdCfg.batteryTemp) + randInt(-3, 3)));
        rdCfg.batteryTemp = tp;
        const vt = Math.max(3720, Math.min(4250, Number(rdCfg.batteryVolt) + randInt(-18, 18)));
        rdCfg.batteryVolt = vt;
        sendWdBridge('exec', { script: `dumpsys battery set level ${lv} >/dev/null 2>&1; dumpsys battery set temp ${tp} >/dev/null 2>&1; dumpsys battery set voltage ${vt} >/dev/null 2>&1` }, 8000);
      }, 60000);
    };

    const renderRdTabs = () => {
      rdTabs.replaceChildren();
      for (const [id, lbl] of [
        ['profile', zh ? '📱 真机档案' : '📱 Device Profile'],
        ['audit', zh ? '🔍 风控检测雷达' : '🔍 Risk Audit'],
        ['camera', zh ? '📷 摄像头 / 相机' : '📷 Camera'],
        ['shell', zh ? '>_ Root Shell' : '>_ Root Shell'],
        ['stack', zh ? '🧰 开源深度方案' : '🧰 Open-Source Stack'],
      ]) {
        const b = el('button', 'tb-tab' + (rdTab === id ? ' on' : ''), lbl);
        b.type = 'button';
        b.onclick = () => {
          if (rdTab === 'camera' && id !== 'camera') stopAndroidCamera();
          rdTab = id;
          if (id === 'camera' && !camPermState) checkCameraPermissionHint();
          renderRdTabs();
          renderRdBody();
        };
        rdTabs.append(b);
      }
    };

    const renderRdBody = () => {
      rdBody.replaceChildren();
      if (rdTab === 'profile') {
        const grid = el('div', 'and-form-grid');
        const mkSel = (lbl, items, val, onChange) => {
          const c = el('div', 'tb-col');
          const s = el('select', 'tb-sel');
          for (const [k, l] of items) {
            const o = el('option', '', l); o.value = k; o.selected = k === val; s.append(o);
          }
          s.onchange = () => onChange(s.value);
          c.append(el('span', 'tb-lbl', lbl), s);
          return c;
        };
        const mkInp = (lbl, val, onChange) => {
          const c = el('div', 'tb-col');
          const inp = el('input', 'tb-inp tb-mono'); inp.value = String(val ?? '');
          inp.oninput = () => onChange(inp.value);
          c.append(el('span', 'tb-lbl', lbl), inp);
          return c;
        };
        const mkGroupedPresetSel = (lbl, presets, val, onChange) => {
          const c = el('div', 'tb-col');
          const s = el('select', 'tb-sel');
          const groups = new Map();
          for (const p of presets) {
            const g = p.group || p.brand || 'Other';
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push(p);
          }
          for (const [gLbl, arr] of groups.entries()) {
            const og = document.createElement('optgroup');
            og.label = gLbl;
            for (const p of arr) {
              const o = el('option', '', p.label); o.value = p.id; o.selected = p.id === val; og.append(o);
            }
            s.append(og);
          }
          s.onchange = () => onChange(s.value);
          c.append(el('span', 'tb-lbl', lbl), s);
          return c;
        };
        grid.append(
          mkGroupedPresetSel(zh ? '旗舰真机机型预设 (22 款 · 6 大品牌)' : 'Flagship Device Preset (22 · 6 Brands)', DEVICE_PRESETS, rdCfg.presetId, (v) => {
            rdCfg.presetId = v;
            const d = DEVICE_PRESETS.find(x => x.id === v) || DEVICE_PRESETS[0];
            rdCfg.serial = randSerial(d.serialPrefix);
            saveRealdevCfg(rdCfg);
            renderRdBody();
          }),
          mkSel(zh ? 'SIM 运营商与时区' : 'Carrier & Timezone', CARRIER_PRESETS.map(c => [c.id, c.label]), rdCfg.carrierId, (v) => { rdCfg.carrierId = v; saveRealdevCfg(rdCfg); }),
          mkSel(zh ? 'GPS 城市预设' : 'GPS City Preset', GPS_PRESETS.map(g => [g.id, g.label]), rdCfg.gpsId, (v) => {
            rdCfg.gpsId = v;
            const g = GPS_PRESETS.find(x => x.id === v);
            if (g) rdCfg.customGps = `${g.lat}, ${g.lon}`;
            saveRealdevCfg(rdCfg);
            renderRdBody();
          }),
          mkInp(zh ? '序列号 (serialno)' : 'Serial No', rdCfg.serial, v => { rdCfg.serial = v.replace(/[^A-Za-z0-9]/g, '').slice(0, 20); saveRealdevCfg(rdCfg); }),
          mkInp(zh ? 'Android ID (16 hex)' : 'Android ID', rdCfg.androidId, v => { rdCfg.androidId = v.trim(); saveRealdevCfg(rdCfg); }),
          mkInp(zh ? '自定义 GPS (lat, lon)' : 'Custom GPS (lat, lon)', rdCfg.customGps, v => { rdCfg.customGps = v; saveRealdevCfg(rdCfg); }),
        );

        const toggles = el('div', 'and-toggles');
        const mkChk = (key, lbl) => {
          const l = el('label', 'and-chk');
          const inp = el('input'); inp.type = 'checkbox'; inp.checked = !!rdCfg[key];
          inp.onchange = () => { rdCfg[key] = inp.checked; saveRealdevCfg(rdCfg); if (key === 'optBatteryDrift') startBatteryDrift(); };
          l.append(inp, el('span', '', lbl));
          return l;
        };
        toggles.append(
          mkChk('optProps', zh ? '真机 Build / 运营商 / 时区伪装' : 'Build / Carrier / TZ Spoof'),
          mkChk('optBattery', zh ? '拔线放电 + 温压仿真' : 'Realistic Battery & Thermal'),
          mkChk('optBatteryDrift', zh ? '每 60s 动态电量/温压微扰' : '60s Battery Drift'),
          mkChk('optHideDebug', zh ? '隐藏 ADB / 开发者选项 / 模拟定位' : 'Hide ADB / DevOpts / MockLoc'),
          mkChk('optCpuinfo', zh ? '/proc/cpuinfo ARM64 SoC 伪装' : 'Bind-mount /proc/cpuinfo'),
          mkChk('optGps', zh ? '注入 GPS 测试定位' : 'Mock GPS Provider'),
          mkChk('optSdcard', zh ? '填充常见 /sdcard 目录痕迹' : 'Seed /sdcard folders'),
          mkChk('optAutoApply', zh ? '系统启动后自动应用' : 'Auto-apply on boot'),
          mkChk('optColdCmdline', zh ? '冷启动内核 cmdline 伪装 (需重载)' : 'Boot cmdline (?realdev=1)'),
        );

        const acts = el('div', 'tb-row');
        const applyBtn = el('button', 'tb-btn sm', zh ? '⚡ 一键应用真机环境' : '⚡ Apply Real-Device Profile');
        const randBtn = el('button', 'tb-btn sec sm', zh ? '🔁 随机化指纹' : '🔁 Randomize Fingerprint');
        const resetBtn = el('button', 'tb-btn sec sm', zh ? '↩ 恢复默认' : '↩ Reset');
        applyBtn.type = randBtn.type = resetBtn.type = 'button';
        applyBtn.onclick = () => runApplyProfile(false);
        randBtn.onclick = () => {
          const d = DEVICE_PRESETS.find(x => x.id === rdCfg.presetId) || DEVICE_PRESETS[0];
          rdCfg.serial = randSerial(d.serialPrefix);
          rdCfg.androidId = randHex(16);
          rdCfg.batteryLevel = randInt(48, 86);
          rdCfg.batteryTemp = randInt(322, 358);
          rdCfg.batteryVolt = randInt(3880, 4150);
          saveRealdevCfg(rdCfg);
          renderRdBody();
        };
        resetBtn.onclick = async () => {
          const res = await sendWdBridge('exec', {
            script: 'dumpsys battery reset >/dev/null 2>&1 || true; umount /proc/cpuinfo >/dev/null 2>&1 || true; umount /system/build.prop >/dev/null 2>&1 || true; settings put global adb_enabled 1 >/dev/null 2>&1 || true; echo "Reset done"',
          }, 15000);
          lastApplyLog = res.ok ? (res.stdout || 'Reset done') : `Failed: ${res.error}`;
          renderRdBody();
        };
        acts.append(applyBtn, randBtn, resetBtn);
        rdBody.append(grid, toggles, acts);
        if (lastApplyLog) rdBody.append(el('pre', 'tb-pre and-pre', lastApplyLog));
      } else if (rdTab === 'audit') {
        const top = el('div', 'tb-row');
        const scanBtn = el('button', 'tb-btn sm', zh ? '🔍 扫描 12 项风控指标' : '🔍 Run 12-Point Risk Audit');
        scanBtn.type = 'button';
        scanBtn.onclick = async () => {
          if (!vmReady) return ctx.host?.toast?.(zh ? '请等待 Android 启动至主屏幕' : 'Wait for Android boot', 'warn');
          scanBtn.disabled = true;
          const res = await sendWdBridge('exec', { script: RISK_AUDIT_SCRIPT }, 20000);
          scanBtn.disabled = false;
          if (!res.ok) return ctx.host?.toast?.(res.error || 'Audit failed', 'error');
          lastAudit = parseAuditOutput(res.stdout);
          renderRdBody();
        };
        top.append(scanBtn);
        if (lastAudit) {
          const cls = lastAudit.score >= 80 ? 'ok' : lastAudit.score >= 55 ? 'warn' : 'err';
          top.append(badge(cls, `${zh ? '真机模拟度评分' : 'Realism Score'}: ${lastAudit.score} / 100`));
        }
        rdBody.append(top);
        if (lastAudit) {
          const tbl = el('table', 'tb-table');
          const tbody = el('tbody');
          for (const it of lastAudit.items) {
            const tr = el('tr');
            const stCls = it.status === 'ok' ? 'ok' : it.status === 'warn' ? 'warn' : 'err';
            const stLbl = it.status === 'ok' ? 'PASS' : it.status === 'warn' ? 'WARN' : 'DETECTED';
            const tdS = el('td'); tdS.append(badge(stCls, stLbl));
            tr.append(tdS, el('td', '', it.name), el('td', 'tb-mono', it.val), el('td', 'tb-lbl', it.tip));
            tbody.append(tr);
          }
          tbl.append(tbody);
          rdBody.append(tbl);
        } else {
          rdBody.append(el('div', 'tb-lbl', zh ? '点击「扫描 12 项风控指标」实时检测当前安卓环境暴露的模拟器特征。' : 'Click Run 12-Point Risk Audit to inspect emulator signals live inside Android.'));
        }
      } else if (rdTab === 'shell') {
        const row = el('div', 'tb-row');
        const cmdInp = el('input', 'tb-inp tb-mono');
        cmdInp.style.flex = '1';
        cmdInp.placeholder = 'getprop ro.product.model';
        const runCmd = el('button', 'tb-btn sm', zh ? '执行' : 'Run');
        runCmd.type = 'button';
        const execCmd = async (c) => {
          if (!vmReady) return ctx.host?.toast?.(zh ? 'VM Shell 尚未就绪' : 'VM Shell not ready', 'warn');
          lastShellOut = `$ ${c}\n...`;
          renderRdBody();
          const res = await sendWdBridge('exec', { script: c }, 25000);
          lastShellOut = `$ ${c}\n` + (res.ok ? `${res.stdout || ''}${res.stderr ? '\n[stderr]\n' + res.stderr : ''}\n[exit ${res.exitCode}]` : `[error] ${res.error}`);
          renderRdBody();
        };
        runCmd.onclick = () => { if (cmdInp.value.trim()) execCmd(cmdInp.value.trim()); };
        cmdInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); runCmd.click(); } };
        row.append(cmdInp, runCmd);
        const presets = el('div', 'tb-row');
        for (const [lbl, c] of [
          [zh ? 'getprop 关键属性' : 'Key getprop', 'getprop | grep -E "ro\\.product\\.|ro\\.build\\.(tags|type|fingerprint)|ro\\.boot\\.|ro\\.hardware|gsm\\."'],
          ['dumpsys battery', 'dumpsys battery'],
          ['/proc/cpuinfo', 'head -n 30 /proc/cpuinfo'],
          [zh ? '第三方包' : '3rd-party pkgs', 'pm list packages -3'],
          [zh ? 'SELinux/内核' : 'SELinux/Kernel', 'uname -a; getenforce 2>/dev/null || true'],
          [zh ? '网络接口' : 'Network', 'ip addr 2>/dev/null || ifconfig'],
        ]) {
          const b = el('button', 'tb-btn sec sm', lbl);
          b.type = 'button';
          b.onclick = () => execCmd(c);
          presets.append(b);
        }
        rdBody.append(row, presets);
        if (lastShellOut) rdBody.append(el('pre', 'tb-pre and-pre', lastShellOut));
      } else if (rdTab === 'stack') {
        const rpCard = el('div', 'tb-col');
        const rpDrop = el('div', 'tb-drop', zh
          ? '导入本机 arm64 版 Magisk `resetprop` 二进制文件（纯浏览器本地写入虚拟机 /data/local/tmp/resetprop，零上传服务端）— 导入后即可在内存中直接改写所有只读 `ro.*` 属性！'
          : 'Import local arm64 Magisk `resetprop` binary into guest /data/local/tmp/resetprop (zero server upload) to rewrite read-only ro.* properties in memory.');
        rpDrop.style.padding = '10px';
        const rpInp = el('input'); rpInp.type = 'file'; rpInp.hidden = true;
        const importRp = async (file) => {
          if (!file) return;
          if (!vmReady) return ctx.host?.toast?.(zh ? '请先等待 Android 启动至主屏幕' : 'Wait for Android boot', 'warn');
          if (file.size > 8 * 1024 * 1024) return ctx.host?.toast?.('File exceeds 8 MB limit', 'error');
          rpImportMsg = zh ? `正在写入 ${file.name} (${formatBytes(file.size)})…` : `Uploading ${file.name}…`;
          renderRdBody();
          const b64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
          const res = await sendWdBridge('writeResetprop', { base64: b64 }, 55000);
          rpImportMsg = res.ok ? `✓ ${res.stdout || '/data/local/tmp/resetprop installed'}` : `✕ ${res.error || res.stderr || 'Failed'}`;
          renderRdBody();
        };
        rpDrop.onclick = () => rpInp.click();
        rpInp.onchange = () => { if (rpInp.files?.[0]) importRp(rpInp.files[0]); rpInp.value = ''; };
        rpCard.append(rpDrop, rpInp);
        if (rpImportMsg) rpCard.append(el('pre', 'tb-pre', rpImportMsg));

        const note = el('div', 'tb-lbl', zh
          ? '客观边界说明：wasmdroid 运行于浏览器 Wasm 虚拟机，可完整伪装属性、电池、调试开关、时区/运营商、GPS、android_id 与部分 /proc 文件；但硬件级 TEE/StrongBox Play Integrity 密钥认证以及底层 Mesa virglrenderer GPU 字符串无法仅靠软件层彻底伪装。完整风控回归测试建议搭配下列开源组件：'
          : 'Boundary note: wasmdroid runs inside a browser Wasm VM. Software props, battery, debug flags, carrier/TZ, GPS, android_id & user storage can be spoofed, while hardware TEE/StrongBox attestation and Mesa virglrenderer GL string remain detectable.');
        note.style.whiteSpace = 'normal';

        const tbl = el('table', 'tb-table');
        const tbody = el('tbody');
        for (const [tool, role, url] of [
          ['Magisk resetprop', zh ? '内存级改写只读 ro.* 系统属性（无磁盘痕迹）' : 'In-memory rewrite of read-only ro.* props', 'https://github.com/topjohnwu/Magisk'],
          ['KernelSU', zh ? '内核态 Root 管理与模块隔离方案' : 'Kernel-based root & module isolation', 'https://github.com/tiann/KernelSU'],
          ['LSPosed + AndroidFaker', zh ? 'Java/Binder 层 Hook IMEI、Android ID、传感器、Build' : 'Xposed API hooks for Build/IDs/Sensors', 'https://github.com/LSPosed/LSPosed'],
          ['PlayIntegrityFork', zh ? '开源 PIF 属性配置，调试完整性检测逻辑' : 'Open-source Play Integrity fingerprint lab', 'https://github.com/osm0sis/PlayIntegrityFork'],
          ['TrickyStore', zh ? '开源 Keystore 证书链测试研究模块' : 'Keystore attestation research module', 'https://github.com/5ec1cff/TrickyStore'],
          ['DeviceInfoHW / Momo', zh ? '常用真机信息与风控/Root 环境检测基准 App' : 'Benchmark hardware & root/emulator checkers', 'https://github.com/topics/android-root-detection'],
        ]) {
          const tr = el('tr');
          const a = el('a', 'tb-sub-link', tool);
          a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          const tdA = el('td'); tdA.append(a);
          tr.append(tdA, el('td', '', role));
          tbody.append(tr);
        }
        tbl.append(tbody);
        rdBody.append(rpCard, note, tbl);
      } else if (rdTab === 'camera') {
        const topRow = el('div', 'tb-row');
        const permCls = camStream ? 'ok' : camPermState === 'denied' ? 'err' : 'warn';
        const permTxt = camStream
          ? (zh ? '● 摄像头运行中' : '● Camera active')
          : camPermState === 'denied'
            ? (zh ? '✕ 权限已拒绝' : '✕ Permission denied')
            : camPermState === 'granted'
              ? (zh ? '● 已授权（未开启）' : '● Granted (idle)')
              : (zh ? '○ 未开启' : '○ Idle');
        topRow.append(badge(permCls, permTxt));
        const toggleCamBtn = el('button', 'tb-btn sm' + (camStream ? ' danger' : ''), camStream ? (zh ? '⏹ 关闭摄像头' : '⏹ Stop Camera') : (zh ? '📷 请求权限 / 开启摄像头' : '📷 Request & Start Camera'));
        toggleCamBtn.type = 'button';
        toggleCamBtn.onclick = () => {
          if (camStream) {
            stopAndroidCamera();
            camStatus = zh ? '○ 摄像头已关闭' : '○ Camera stopped';
            renderRdBody();
          } else {
            startAndroidCamera();
          }
        };
        const flipBtn = el('button', 'tb-btn sec sm', zh ? '🔄 切换前后摄' : '🔄 Flip');
        flipBtn.type = 'button';
        flipBtn.onclick = () => {
          camDeviceId = '';
          camFacing = camFacing === 'user' ? 'environment' : 'user';
          if (camStream) startAndroidCamera();
          else renderRdBody();
        };
        const mirLbl = el('label', 'and-chk');
        const mirChk = document.createElement('input');
        mirChk.type = 'checkbox';
        mirChk.checked = camMirror;
        mirChk.onchange = () => {
          camMirror = mirChk.checked;
          if (camVideoEl) camVideoEl.classList.toggle('mirror', camMirror);
        };
        mirLbl.append(mirChk, el('span', '', zh ? '镜像预览' : 'Mirror'));
        topRow.append(toggleCamBtn, flipBtn, mirLbl);
        if (camDevices.length > 0) {
          const devSel = el('select', 'tb-sel');
          devSel.style.width = 'auto';
          devSel.style.maxWidth = '220px';
          devSel.style.height = '24px';
          devSel.style.fontSize = '11px';
          camDevices.forEach((d, idx) => {
            const o = el('option', '', d.label || `${zh ? '摄像头' : 'Camera'} ${idx + 1}`);
            o.value = d.deviceId;
            o.selected = d.deviceId === camDeviceId;
            devSel.append(o);
          });
          devSel.onchange = () => {
            camDeviceId = devSel.value;
            if (camStream) startAndroidCamera();
          };
          topRow.append(devSel);
        }

        const viewWrap = el('div', 'cam-inline-grid');
        const stageBox = el('div', 'cam-stage cam-stage-sm');
        const vid = document.createElement('video');
        vid.autoplay = true;
        vid.playsInline = true;
        vid.muted = true;
        vid.className = 'cam-video' + (camMirror ? ' mirror' : '');
        if (camStream) vid.srcObject = camStream;
        camVideoEl = vid;
        stageBox.append(vid);
        if (!camStream) {
          const ph = el('div', 'cam-empty', zh ? '点击上方「请求权限 / 开启摄像头」启动实时预览' : 'Click Request & Start Camera above to preview');
          stageBox.append(ph);
        }

        const side = el('div', 'tb-col');
        const actRow = el('div', 'tb-row');
        const snapBtn = el('button', 'tb-btn sm', zh ? '📸 拍照写入安卓相册' : '📸 Capture to Android Gallery');
        snapBtn.type = 'button';
        snapBtn.disabled = !camStream;
        snapBtn.onclick = async () => {
          if (!camStream || !camVideoEl || !camVideoEl.videoWidth) {
            ctx.host?.toast?.(zh ? '请先开启摄像头并等待画面就绪' : 'Start camera and wait for video', 'warn');
            return;
          }
          const cv = document.createElement('canvas');
          cv.width = camVideoEl.videoWidth;
          cv.height = camVideoEl.videoHeight;
          const cx = cv.getContext('2d');
          if (camMirror) {
            cx.translate(cv.width, 0);
            cx.scale(-1, 1);
          }
          cx.drawImage(camVideoEl, 0, 0, cv.width, cv.height);
          const dataUrl = cv.toDataURL('image/jpeg', 0.9);
          camLastPhoto = dataUrl;
          const b64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
          const now = new Date();
          const pad = (n) => String(n).padStart(2, '0');
          const fname = `IMG_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.jpg`;
          if (!vmReady) {
            camPushLog = zh
              ? `[仅本地预览] 已拍照 (${fname})，但 Android VM Shell 尚未就绪；请等待启动至主屏幕后再写入 /sdcard/DCIM/Camera/`
              : `[Local preview] Captured ${fname}. Wait for Android boot to push into /sdcard/DCIM/Camera/`;
            ctx.host?.toast?.(zh ? '已拍照（等待 Android 启动后可写入相册）' : 'Captured (wait for Android boot to push)', 'warn');
            renderRdBody();
            return;
          }
          camPushLog = zh ? `正在写入 /sdcard/DCIM/Camera/${fname}…` : `Writing /sdcard/DCIM/Camera/${fname}…`;
          renderRdBody();
          const res = await sendWdBridge('writeMedia', { filename: fname, base64: b64 }, 45000);
          camPushLog = res.ok
            ? (zh
              ? `✓ 已写入 ${res.path} 并触发 MediaScanner 刷新相册\n${res.stdout || ''}`.trim()
              : `✓ Saved ${res.path} & triggered MEDIA_SCANNER_SCAN_FILE\n${res.stdout || ''}`.trim())
            : `✕ ${res.error || res.stderr || 'Failed'}`;
          ctx.host?.toast?.(res.ok ? (zh ? `已写入安卓相册: ${fname}` : `Saved to Android Gallery: ${fname}`) : (zh ? '写入安卓相册失败' : 'Push failed'), res.ok ? 'info' : 'error');
          if (rdTab === 'camera') renderRdBody();
        };
        actRow.append(snapBtn);
        if (camLastPhoto) {
          const dlBtn = el('button', 'tb-btn sec sm', zh ? '💾 下载照片' : '💾 Download');
          dlBtn.type = 'button';
          dlBtn.onclick = () => {
            const a = document.createElement('a');
            a.href = camLastPhoto;
            a.download = `android-cam-${Date.now()}.jpg`;
            a.click();
          };
          actRow.append(dlBtn);
        }
        side.append(actRow);
        if (camStatus) side.append(el('div', 'tb-lbl', camStatus));
        if (camLastPhoto) {
          const img = document.createElement('img');
          img.src = camLastPhoto;
          img.alt = zh ? '最近拍摄照片预览' : 'Captured photo preview';
          img.className = 'cam-thumb';
          side.append(img);
        }
        if (camPushLog) side.append(el('pre', 'tb-pre and-pre', camPushLog));
        const note = el('div', 'tb-lbl', zh
          ? '说明：已通过 iframe allow="camera; microphone" 将浏览器摄像头/麦克风权限委托给 /android-vm/。由于 wasmdroid 当前 Wasm 内核暂未实现原生 virtio-camera / Camera2 HAL，此处拍摄的照片会直接桥接写入安卓 /sdcard/DCIM/Camera/ 并触发 MediaStore 扫描，供 App 测试相册选择、拍照上传等流程。'
          : 'Note: camera & microphone permissions are delegated to /android-vm/ via allow="camera; microphone". Because wasmdroid\'s Wasm kernel lacks a native virtio-camera Camera2 HAL, captured webcam photos are bridged directly into /sdcard/DCIM/Camera/ and indexed via MEDIA_SCANNER_SCAN_FILE.');
        note.style.whiteSpace = 'normal';
        side.append(note);
        viewWrap.append(stageBox, side);
        rdBody.append(topRow, viewWrap);
      }
    };
    rdDrawer.append(rdTabs, rdBody);
    renderRdTabs();
    renderRdBody();
    // ---------- Collapsible APK arm64 Inspector Drawer ----------
    const apkDrawer = el('div', 'tb-card');
    apkDrawer.hidden = true;
    apkDrawer.style.flex = 'none';
    const apkDrop = el('div', 'tb-drop', zh
      ? '拖拽 .apk / .apks / .xapk / .apkm 到此处（或点击选择）检查 arm64-v8a 兼容性 — 仅读取 ZIP 索引，零上传；验证通过后可直接拖进下方手机屏幕安装'
      : 'Drop .apk / .apks / .xapk / .apkm here (or click) to check arm64-v8a compatibility locally — then drop the file onto the Android screen below to sideload');
    apkDrop.style.padding = '12px';
    const apkInp = el('input');
    apkInp.type = 'file';
    apkInp.accept = '.apk,.apks,.xapk,.apkm,.zip';
    apkInp.hidden = true;
    const apkOut = el('div', 'tb-col');
    apkOut.hidden = true;
    apkDrawer.append(apkDrop, apkInp, apkOut);

    async function inspectApkFile(file) {
      if (!file) return;
      apkOut.hidden = false;
      apkOut.replaceChildren(el('div', 'tb-lbl', zh ? `正在解析 ${file.name} (${formatBytes(file.size)})…` : `Inspecting ${file.name} (${formatBytes(file.size)})…`));
      try {
        const parsed = await readZipEntries(file);
        if (!alive) return;
        const info = analyzePackage(file.name, file.size, parsed);
        let cls = 'warn', txt = zh ? '架构未明确' : 'ABI unclear';
        if (info.compat === 'compatible') { cls = 'ok'; txt = zh ? '✓ 包含 arm64-v8a，可直接拖入模拟器安装' : '✓ Includes arm64-v8a — ready to drag into emulator'; }
        else if (info.compat === 'pure-dex') { cls = 'ok'; txt = zh ? '✓ 纯 DEX（无原生库），通常兼容' : '✓ Pure DEX APK — usually compatible'; }
        else if (info.compat === 'incompatible') { cls = 'err'; txt = zh ? `✕ 仅 [${info.abiList.join(', ')}]，缺少 arm64-v8a` : `✕ Only [${info.abiList.join(', ')}], missing arm64-v8a`; }
        const row = el('div', 'tb-row');
        row.append(el('strong', '', `${info.fileName} (${formatBytes(info.fileSize)})`), badge('', `${info.entryCount} entries`), badge(cls, txt));
        const meta = el('div', 'tb-lbl', `ABIs: ${info.abiList.length ? info.abiList.join(', ') : 'pure DEX'} · DEX: ${info.dexCount}${info.apks.length ? ` · Split APKs: ${info.apks.length}` : ''}${info.obbs.length ? ` · OBB: ${info.obbs.length}` : ''}`);
        meta.style.whiteSpace = 'normal';
        apkOut.replaceChildren(row, meta);
      } catch (e) {
        if (!alive) return;
        apkOut.replaceChildren(badge('err', `${zh ? '解析失败' : 'Failed'}: ${e.message}`));
      }
    }
    apkDrop.onclick = () => apkInp.click();
    apkInp.onchange = () => { if (apkInp.files?.[0]) inspectApkFile(apkInp.files[0]); apkInp.value = ''; };
    apkDrop.ondragover = (e) => { e.preventDefault(); apkDrop.classList.add('drag'); };
    apkDrop.ondragleave = () => apkDrop.classList.remove('drag');
    apkDrop.ondrop = (e) => { e.preventDefault(); apkDrop.classList.remove('drag'); if (e.dataTransfer?.files?.[0]) inspectApkFile(e.dataTransfer.files[0]); };

    // ---------- Collapsible Wisp Network Relay Drawer ----------
    const wispDrawer = el('div', 'tb-card');
    wispDrawer.hidden = true;
    wispDrawer.style.flex = 'none';
    const wispTitle = el('div', 'tb-lbl', zh
      ? '配置手机上网的 Wisp WebSocket 中继（留空默认保留虚拟网卡以秒开快照；公网未设 WEBIDE_ANDROID_WISP=1 时自动离线；填 0 将禁用网卡并强制冷启动；也可填私有中继 ws://127.0.0.1:6001/）'
      : 'Configure Wisp WebSocket relay (leave empty to keep virtual NIC for snapshot boot — offline on public hosts unless WEBIDE_ANDROID_WISP=1; 0 disables NIC & forces cold boot; or ws://127.0.0.1:6001/)');
    wispTitle.style.whiteSpace = 'normal';
    const wispRow = el('div', 'tb-row');
    const wispInp = el('input', 'tb-inp tb-mono');
    wispInp.style.flex = '1';
    wispInp.placeholder = 'auto (/android-vm/wisp/) | 0 | ws://127.0.0.1:6001/';
    try { wispInp.value = localStorage.getItem(WISP_STORAGE_KEY) || ''; } catch {}
    const wispApply = el('button', 'tb-btn sm', zh ? '应用并重启模拟器' : 'Apply & Reload');
    const wispReset = el('button', 'tb-btn sec sm', zh ? '恢复自动' : 'Auto');
    const relayCmd = /win/i.test(navigator.userAgent || '')
      ? 'irm https://wasmdroid.dev/relay.ps1 | iex'
      : 'curl -fsSL https://wasmdroid.dev/relay.sh | sh';
    const relayCp = el('button', 'tb-btn sec sm', zh ? '复制私有中继命令 (UDP/不限速)' : 'Copy Private Relay Cmd');
    wispApply.type = wispReset.type = relayCp.type = 'button';
    relayCp.onclick = () => copyText(relayCmd);
    wispRow.append(wispInp, wispApply, wispReset, relayCp);
    wispDrawer.append(wispTitle, wispRow);

    rdBtn.onclick = () => {
      rdDrawer.hidden = !rdDrawer.hidden;
      if (rdDrawer.hidden) stopAndroidCamera();
      else { apkDrawer.hidden = true; wispDrawer.hidden = true; }
    };
    camBtn.onclick = () => {
      if (!rdDrawer.hidden && rdTab === 'camera') {
        rdDrawer.hidden = true;
        stopAndroidCamera();
        return;
      }
      rdDrawer.hidden = false;
      apkDrawer.hidden = true;
      wispDrawer.hidden = true;
      rdTab = 'camera';
      checkCameraPermissionHint();
      renderRdTabs();
      renderRdBody();
    };
    apkBtn.onclick = () => {
      apkDrawer.hidden = !apkDrawer.hidden;
      if (!apkDrawer.hidden) { wispDrawer.hidden = true; rdDrawer.hidden = true; stopAndroidCamera(); }
    };
    wispBtn.onclick = () => {
      wispDrawer.hidden = !wispDrawer.hidden;
      if (!wispDrawer.hidden) { apkDrawer.hidden = true; rdDrawer.hidden = true; stopAndroidCamera(); }
    };

    // ---------- Main Embedded Emulator Stage ----------
    const stage = el('div', '');
    stage.style.position = 'relative';
    stage.style.flex = '1';
    stage.style.minHeight = '420px';
    stage.style.borderRadius = '10px';
    stage.style.overflow = 'hidden';
    stage.style.border = '1px solid var(--border)';
    stage.style.background = '#050509';
    stage.style.display = 'flex';
    stage.style.flexDirection = 'column';

    root.append(bar, rdDrawer, apkDrawer, wispDrawer, stage);

    // Fetch backend Wisp capability status
    let serverStatus = { ok: false, wispEnabled: false, wispPath: '/android-vm/wisp/' };
    try {
      const r = await fetch('/android-vm/status', { signal: ac.signal });
      if (r.ok) serverStatus = await r.json();
    } catch {}
    if (!alive) return;

    const customWisp = (() => { try { return localStorage.getItem(WISP_STORAGE_KEY) || ''; } catch { return ''; } })();
    const builtInWisp = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${serverStatus.wispPath || '/android-vm/wisp/'}`;

    function effectiveWispParam() {
      const raw = (wispInp.value || customWisp || '').trim();
      if (raw === '0') return '0';
      const valid = isValidWispUrl(raw);
      return valid || builtInWisp;
    }

    function syncNetBadge(param) {
      if (param === '0') {
        netBadge.className = 'tb-badge warn';
        netBadge.textContent = zh ? '○ 已禁用网卡 (将跳过快照冷启动)' : '○ NIC disabled (cold boot)';
      } else if (param === builtInWisp) {
        if (serverStatus.wispEnabled) {
          netBadge.className = 'tb-badge ok';
          netBadge.textContent = zh ? '● 内置 Wisp 联网就绪' : '● Built-in Wisp Network';
        } else {
          netBadge.className = 'tb-badge warn';
          netBadge.textContent = zh ? '○ 离线模式 (快照正常启动，可本地装 APK)' : '○ Offline (snapshot boots, local APKs work)';
        }
      } else {
        netBadge.className = 'tb-badge ok';
        netBadge.textContent = zh ? '● 自定义 Wisp 中继' : '● Custom Wisp Relay';
      }
    }

    // Check browser capabilities required to run wasmdroid inside current page
    const isolated = Boolean(window.crossOriginIsolated);
    const hasJspi = typeof WebAssembly === 'object' && typeof WebAssembly.Suspending === 'function';
    const gl = probeWebGL2();
    const hasOpfs = typeof navigator.storage?.getDirectory === 'function';
    const canEmbedRun = isolated && hasJspi && gl.ok && hasOpfs && !browser.isIOS && !browser.isSafari;

    function mountEmulator() {
      const wispParam = effectiveWispParam();
      syncNetBadge(wispParam);
      const mem = MEM_ALLOWED.has(memSel.value) ? Number(memSel.value) : 4096;
      const freshQs = mem > 2048 ? 'fresh=1&' : '';
      const rdQs = rdCfg.optColdCmdline ? `realdev=1&sn=${encodeURIComponent(rdCfg.serial || '')}&` : '';

      const url = `/android-vm/?${freshQs}${rdQs}mem=${mem}&dark=1&wisp=${encodeURIComponent(wispParam)}`;
      const overlay = el('div', '');
      overlay.style.cssText = 'position:absolute;inset:0;display:grid;place-content:center;gap:10px;padding:24px;text-align:center;background:#07070d;z-index:2;';
      const oTitle = el('div', 'tb-head-title', zh
        ? `正在当前页面加载 Android 17 (${Math.round(mem / 1024)} GB 内存 · wasmdroid Wasm)…`
        : `Loading Android 17 (${Math.round(mem / 1024)} GB RAM · wasmdroid Wasm) inside this tab…`);
      const oSub = el('div', 'tb-lbl', zh
        ? (mem > 2048
          ? `当前为 ${Math.round(mem / 1024)} GB 内存冷启动模式（首次约 45–60 秒；进入后在系统内 Save my phone 保存到 OPFS 下次可秒开；如需立即体验预置快照，可在右上角切回 2 GB）。`
          : '首次打开服务端将从 GitHub Releases 流式拉取约 15 MB 网页内核包（之后缓存在内存与浏览器 OPFS 中）；进入后点击 Start 即可使用，支持直接拖拽 arm64 .apk 安装。')
        : (mem > 2048
          ? `${Math.round(mem / 1024)} GB RAM uses fresh cold boot (~45–60s first time; save your phone to OPFS for fast resume later, or pick 2 GB above for the 2.6s pre-built snapshot).`
          : 'On first open, the stateless host fetches the 15 MB Wasm page bundle cleanly in memory and streams system snapshots to browser OPFS; press Start inside Android once loaded.'));
      oSub.style.whiteSpace = 'normal';
      oSub.style.maxWidth = '560px';
      oSub.style.justifyContent = 'center';
      overlay.append(oTitle, oSub);

      const frame = document.createElement('iframe');
      frame.style.cssText = 'width:100%;height:100%;flex:1;border:0;background:#000;';
      frame.allow = 'cross-origin-isolated; clipboard-read; clipboard-write; autoplay; camera; microphone';
      frame.title = zh ? 'Web 安卓模拟器 (wasmdroid)' : 'Web Android Emulator (wasmdroid)';
      frame.onload = () => {
        overlay.hidden = true;
      };
      frame.onerror = () => {
        oTitle.textContent = zh ? '模拟器运行时加载失败' : 'Failed to load Android runtime';
      };
      frame.src = url;
      activeFrame = frame;
      setShellReady(false);
      stage.replaceChildren(overlay, frame);
    }

    function showPreflightFallback() {
      const wispParam = effectiveWispParam();
      syncNetBadge(wispParam);
      const wrap = el('div', '');
      wrap.style.cssText = 'padding:20px;overflow:auto;display:grid;gap:12px;align-content:start;';
      const card = el('div', 'tb-card');
      const title = el('div', 'tb-head-title', zh ? '当前浏览器上下文无法直接运行 Wasm 安卓虚拟机' : 'Current Browser Context Missing Required Capabilities');
      const grid = el('div', 'tb-grid3');
      const item = (k, ok, msg) => {
        const c = el('div', 'tb-kpi');
        const r = el('div', 'tb-row');
        r.append(el('span', 'tb-kpi-k', k), el('span', 'sp'), badge(ok ? 'ok' : 'err', ok ? 'OK' : (zh ? '缺失' : 'Missing')));
        const v = el('div', 'tb-kpi-v', msg);
        v.style.fontSize = '12.5px';
        c.append(r, v);
        return c;
      };
      grid.append(
        item('Cross-Origin Isolated', isolated, isolated ? 'SharedArrayBuffer ready' : (zh ? '需要 HTTPS 或 localhost 访问以启用 SharedArrayBuffer' : 'Requires HTTPS or localhost for SharedArrayBuffer')),
        item('WebAssembly JSPI', hasJspi, hasJspi ? 'WebAssembly.Suspending()' : (zh ? '请使用桌面 Chrome / Edge / Firefox 或 Android Chrome' : 'Use Chrome, Edge, Firefox, or Android Chrome')),
        item('WebGL2 + OPFS', gl.ok && hasOpfs, (gl.ok && hasOpfs) ? (gl.renderer || 'WebGL2 + OPFS ready') : (zh ? '需要开启 WebGL2 硬件加速与 OPFS 存储' : 'Requires WebGL2 and OPFS storage'))
      );
      const hint = el('div', 'tb-lbl', zh
        ? '提示：Safari / iPhone / iPad 暂不支持 WebAssembly JSPI；若当前通过明文 http://<VPS-IP> 访问，浏览器会禁用 SharedArrayBuffer，请改用 HTTPS 或 http://127.0.0.1:47321/。'
        : 'Note: Safari/iOS lacks WebAssembly JSPI, and plain http://<IP> disables SharedArrayBuffer. Use Chrome/Edge/Firefox over HTTPS or localhost.');
      hint.style.whiteSpace = 'normal';
      const tryBtn = el('button', 'tb-btn sm', zh ? '仍尝试在当前页面加载' : 'Attempt Load Anyway');
      tryBtn.type = 'button';
      tryBtn.onclick = () => mountEmulator();
      card.append(title, grid, hint, tryBtn);
      wrap.append(card);
      stage.replaceChildren(wrap);
    }

    wispApply.onclick = () => {
      const v = wispInp.value.trim();
      if (v && v !== '0' && !isValidWispUrl(v)) {
        ctx.host?.toast?.(zh ? '请输入有效的 ws:// 或 wss:// 地址，或填 0 表示离线' : 'Enter a valid ws:// or wss:// URL, or 0 for offline', 'warn');
        return;
      }
      try {
        if (v) localStorage.setItem(WISP_STORAGE_KEY, v);
        else localStorage.removeItem(WISP_STORAGE_KEY);
      } catch {}
      wispDrawer.hidden = true;
      mountEmulator();
    };
    wispReset.onclick = () => {
      wispInp.value = '';
      try { localStorage.removeItem(WISP_STORAGE_KEY); } catch {}
      wispDrawer.hidden = true;
      mountEmulator();
    };
    memSel.onchange = () => {
      try { localStorage.setItem(MEM_STORAGE_KEY, memSel.value); } catch {}
      mountEmulator();
    };
    reloadBtn.onclick = () => mountEmulator();
    fsBtn.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else stage.requestFullscreen?.().catch(() => {});
    };

    if (canEmbedRun) mountEmulator();
    else showPreflightFallback();
  };
})();
