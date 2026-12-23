/* WebIDE Shared 5-Year (2022-2026) Mainstream Mobile Device Catalog
 * Covers Apple iPhone, Google Pixel, Samsung Galaxy, Xiaomi/Redmi, OPPO, vivo/iQOO,
 * OnePlus, Huawei/Honor, Foldables, Landscape Phones, Tablets & PC viewports.
 * Strictly zero CDN / zero eval / zero dynamic Function / safe DOM APIs only. */
(function () {
  'use strict';

  const DEVICES = [
    // --- Apple iPhone (2022-2026) ---
    { id: 'iphone17promax', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 17 Pro Max', year: 2025, width: 440, height: 956, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone17pro', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 17 / 17 Pro', year: 2025, width: 402, height: 874, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone17air', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 17 Air', year: 2025, width: 420, height: 912, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone16promax', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 16 Pro Max', year: 2024, width: 440, height: 956, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone16pro', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 16 Pro', year: 2024, width: 402, height: 874, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone16plus', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 16 Plus', year: 2024, width: 430, height: 932, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone16', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 16', year: 2024, width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone15promax', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 15 Pro Max / Plus', year: 2023, width: 430, height: 932, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone15', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 15 / 15 Pro', year: 2023, width: 393, height: 852, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone14promax', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 14 Pro Max', year: 2022, width: 430, height: 932, dpr: 3, notch: 'island', platform: 'ios', category: 'phone' },
    { id: 'iphone14', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 14 / 13', year: 2022, width: 390, height: 844, dpr: 3, notch: 'notch', platform: 'ios', category: 'phone' },
    { id: 'iphone13mini', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone 13 mini', year: 2021, width: 375, height: 812, dpr: 3, notch: 'notch', platform: 'ios', category: 'phone' },
    { id: 'iphonese', brand: 'Apple', group: 'Apple iPhone', name: 'iPhone SE (3rd Gen)', year: 2022, width: 375, height: 667, dpr: 2, notch: 'none', platform: 'ios', category: 'phone' },

    // --- Google Pixel (2022-2026) ---
    { id: 'pixel10proxl', brand: 'Google', group: 'Google Pixel', name: 'Pixel 10 Pro XL', year: 2025, width: 448, height: 998, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel10pro', brand: 'Google', group: 'Google Pixel', name: 'Pixel 10 / 10 Pro', year: 2025, width: 412, height: 915, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel9proxl', brand: 'Google', group: 'Google Pixel', name: 'Pixel 9 Pro XL', year: 2024, width: 448, height: 998, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel9pro', brand: 'Google', group: 'Google Pixel', name: 'Pixel 9 / 9 Pro', year: 2024, width: 412, height: 915, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel9profold', brand: 'Google', group: 'Google Pixel', name: 'Pixel 9 Pro Fold (展开)', year: 2024, width: 692, height: 717, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel8pro', brand: 'Google', group: 'Google Pixel', name: 'Pixel 8 Pro', year: 2023, width: 448, height: 998, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel8', brand: 'Google', group: 'Google Pixel', name: 'Pixel 8 / 8a', year: 2023, width: 412, height: 915, dpr: 2.6, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'pixel7pro', brand: 'Google', group: 'Google Pixel', name: 'Pixel 7 Pro', year: 2022, width: 412, height: 892, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },

    // --- Samsung Galaxy (2022-2026) ---
    { id: 's26ultra', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S26 Ultra', year: 2026, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 's25ultra', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S25 Ultra', year: 2025, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 's25', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S25 / S24', year: 2025, width: 360, height: 780, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 's24ultra', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S24 Ultra', year: 2024, width: 412, height: 891, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 's23ultra', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S23 Ultra', year: 2023, width: 412, height: 883, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 's22', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy S22 / S23', year: 2022, width: 360, height: 780, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'zfold6', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy Z Fold6 (内屏展开)', year: 2024, width: 717, height: 829, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'zfold6cover', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy Z Fold6 (超窄外屏)', year: 2024, width: 322, height: 788, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'zflip6', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy Z Flip6 (22:9 长屏)', year: 2024, width: 360, height: 880, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'galaxya55', brand: 'Samsung', group: 'Samsung Galaxy', name: 'Galaxy A55 / A54', year: 2024, width: 360, height: 780, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },

    // --- Xiaomi / Redmi (2022-2026) ---
    { id: 'xiaomi16pro', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 16 Pro', year: 2025, width: 400, height: 890, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'xiaomi15ultra', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 15 Pro / Ultra', year: 2025, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'xiaomi15', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 15', year: 2024, width: 400, height: 890, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'xiaomi14ultra', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 14 / Pro / Ultra', year: 2024, width: 400, height: 890, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'xiaomi13', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 13 / 13 Pro', year: 2023, width: 393, height: 873, dpr: 2.75, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'xiaomi12', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi 12 / 12S', year: 2022, width: 393, height: 873, dpr: 2.75, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'redmik80pro', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Redmi K80 / K70 Pro', year: 2024, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'redminote14', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Redmi Note 14 / 13', year: 2024, width: 360, height: 800, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'mixfold4', brand: 'Xiaomi', group: 'Xiaomi / Redmi', name: 'Xiaomi MIX Fold 4 (展开)', year: 2024, width: 744, height: 828, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },

    // --- OPPO (2022-2026) ---
    { id: 'findx8ultra', brand: 'OPPO', group: 'OPPO', name: 'Find X8 Pro / Ultra', year: 2025, width: 420, height: 926, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'findx8', brand: 'OPPO', group: 'OPPO', name: 'Find X8', year: 2024, width: 420, height: 920, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'findx7ultra', brand: 'OPPO', group: 'OPPO', name: 'Find X7 Ultra', year: 2024, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'findx6pro', brand: 'OPPO', group: 'OPPO', name: 'Find X6 Pro', year: 2023, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'findx5pro', brand: 'OPPO', group: 'OPPO', name: 'Find X5 Pro', year: 2022, width: 412, height: 924, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'reno13pro', brand: 'OPPO', group: 'OPPO', name: 'Reno 13 / 12 Pro', year: 2024, width: 412, height: 915, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'findn5', brand: 'OPPO', group: 'OPPO', name: 'Find N5 / N3 (折叠展开)', year: 2025, width: 756, height: 816, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },

    // --- vivo / iQOO (2022-2026) ---
    { id: 'vivox200ultra', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X200 Pro / Ultra', year: 2025, width: 420, height: 933, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'vivox200promini', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X200 Pro mini', year: 2024, width: 405, height: 880, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'vivox100ultra', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X100 / Ultra', year: 2024, width: 420, height: 933, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'vivox90pro', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X90 Pro+', year: 2022, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'vivox80', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X80', year: 2022, width: 393, height: 873, dpr: 2.75, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'iqoo13', brand: 'vivo', group: 'vivo / iQOO', name: 'iQOO 13 / 12', year: 2024, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'vivoxfold3', brand: 'vivo', group: 'vivo / iQOO', name: 'vivo X Fold3 Pro (展开)', year: 2024, width: 735, height: 826, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },

    // --- OnePlus (2022-2026) ---
    { id: 'oneplus13', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus 13', year: 2024, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'oneplus13t', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus 13T / Ace 5', year: 2025, width: 412, height: 915, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'oneplus12', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus 12', year: 2023, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'oneplus11', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus 11', year: 2023, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'oneplus10pro', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus 10 Pro', year: 2022, width: 412, height: 915, dpr: 3.5, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'oneplusopen', brand: 'OnePlus', group: 'OnePlus', name: 'OnePlus Open (展开)', year: 2023, width: 756, height: 814, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },

    // --- Huawei / Honor (2022-2026) ---
    { id: 'mate70pro', brand: 'Huawei', group: 'Huawei / Honor', name: 'Mate 70 Pro', year: 2024, width: 439, height: 944, dpr: 3, notch: 'island', platform: 'android', category: 'phone' },
    { id: 'pura70ultra', brand: 'Huawei', group: 'Huawei / Honor', name: 'Pura 70 Ultra', year: 2024, width: 420, height: 948, dpr: 3, notch: 'punch', platform: 'android', category: 'phone' },
    { id: 'mate60pro', brand: 'Huawei', group: 'Huawei / Honor', name: 'Mate 60 Pro', year: 2023, width: 420, height: 906, dpr: 3, notch: 'island', platform: 'android', category: 'phone' },
    { id: 'magic7pro', brand: 'Honor', group: 'Huawei / Honor', name: 'Honor Magic7 Pro', year: 2024, width: 427, height: 933, dpr: 3, notch: 'island', platform: 'android', category: 'phone' },

    // --- Special / Landscape / Tablet / PC ---
    { id: 'landPhone', brand: 'Landscape', group: '横屏 / 平板 / PC', name: '横屏旗舰', year: 2025, width: 852, height: 393, dpr: 3, notch: 'island', platform: 'ios', orient: 'landscape', category: 'landscape' },
    { id: 'ultrashort', brand: 'Landscape', group: '横屏 / 平板 / PC', name: '超矮横屏 (Feed 极端)', year: 2025, width: 802, height: 289, dpr: 3, notch: 'none', platform: 'android', orient: 'landscape', category: 'landscape' },
    { id: 'ipad', brand: 'Apple', group: '横屏 / 平板 / PC', name: 'iPad Mini', year: 2024, width: 768, height: 1024, dpr: 2, notch: 'none', platform: 'ios', category: 'tablet' },
    { id: 'ipadpro11', brand: 'Apple', group: '横屏 / 平板 / PC', name: 'iPad Pro 11"', year: 2024, width: 834, height: 1194, dpr: 2, notch: 'none', platform: 'ios', category: 'tablet' },
    { id: 'pc', brand: 'PC', group: '横屏 / 平板 / PC', name: 'PC 宽屏预览', year: 2025, width: 960, height: 540, dpr: 1, notch: 'none', platform: 'pc', orient: 'landscape', category: 'pc' },
    { id: 'pc1280', brand: 'PC', group: '横屏 / 平板 / PC', name: 'PC 高清 720p', year: 2025, width: 1280, height: 720, dpr: 1, notch: 'none', platform: 'pc', orient: 'landscape', category: 'pc' },
  ];

  const ALIASES = {
    android: 'pixel9pro',
    android360: 'redminote14',
    androidsm: 's25',
    se: 'iphonese',
    pixel8a: 'pixel8',
    s24: 's25',
    xiaomi14: 'xiaomi14ultra',
  };

  const REPRESENTATIVE_MATRIX_IDS = [
    'iphone16promax',
    'iphone15',
    'iphonese',
    'pixel9pro',
    's25',
    'zfold6cover',
    'zfold6',
    'redminote14',
    'findx8ultra',
    'landPhone',
    'ultrashort',
    'pc',
  ];

  function getDevices({ includeLandscape = false, includeTablet = false, includePc = false } = {}) {
    return DEVICES.filter((d) => {
      if (d.category === 'phone') return true;
      if (d.category === 'landscape') return includeLandscape;
      if (d.category === 'tablet') return includeTablet;
      if (d.category === 'pc') return includePc;
      return false;
    }).map(d => ({ ...d }));
  }

  function findDevice(id, list) {
    const pool = Array.isArray(list) && list.length ? list : DEVICES;
    const raw = String(id || '').trim();
    if (!raw) return pool[0] || null;
    const exact = pool.find(d => d.id === raw);
    if (exact) return exact;
    const mapped = ALIASES[raw];
    if (mapped) {
      const hit = pool.find(d => d.id === mapped);
      if (hit) return hit;
    }
    return null;
  }

  function populateDeviceSelect(sel, { includeLandscape = false, includeTablet = false, includePc = false, selectedId = 'iphone15', zh = true } = {}) {
    const list = getDevices({ includeLandscape, includeTablet, includePc });
    sel.replaceChildren();
    const groups = new Map();
    for (const d of list) {
      const gKey = d.group || d.brand;
      if (!groups.has(gKey)) groups.set(gKey, []);
      groups.get(gKey).push(d);
    }
    const target = findDevice(selectedId, list) || list[0];
    for (const [gLabel, items] of groups.entries()) {
      const og = document.createElement('optgroup');
      og.label = gLabel;
      for (const d of items) {
        const o = document.createElement('option');
        o.value = d.id;
        o.textContent = `${d.name} · ${d.width}×${d.height} @${d.dpr}x`;
        if (target && d.id === target.id) o.selected = true;
        og.append(o);
      }
      sel.append(og);
    }
    if (!zh && sel.querySelector('optgroup[label="横屏 / 平板 / PC"]')) {
      sel.querySelector('optgroup[label="横屏 / 平板 / PC"]').label = 'Landscape / Tablet / PC';
    }
    return { list, selected: target };
  }

  window.WebIDEDeviceCatalog = {
    ALL: DEVICES,
    ALIASES,
    REPRESENTATIVE_MATRIX_IDS,
    getDevices,
    findDevice,
    populateDeviceSelect,
  };
})();
