/* ซอร์สโค้ดหลักของโปรแกรม (JSX)
   แก้ไขไฟล์นี้แล้วรัน `npm run build` เพื่อสร้าง assets/app.js และ assets/app.css ใหม่
   (index.html โหลดไฟล์ที่ build แล้ว ไม่ได้อ่านไฟล์นี้โดยตรง) */
        const { useState, useMemo, useEffect } = React;

        /* ═══════════════════════════════════════════════════════════════════
           ระบบบันทึกพารามิเตอร์ล่าสุด
           - ห่อ localStorage ด้วย try/catch ทุกจุด บางเบราว์เซอร์/โหมดส่วนตัว
             จะ throw SecurityError ซึ่งจะทำให้ทั้งหน้าขาวถ้าไม่ดัก
           - มี SCHEMA version กันข้อมูลเก่าที่โครงสร้างไม่ตรงทำให้โปรแกรมพัง
           ═══════════════════════════════════════════════════════════════════ */
        const STORE_KEY = 'rw-stability-params';
        const SCHEMA = 1;

        const store = (function () {
            var ok = false;
            try {
                window.localStorage.setItem('__rwtest', '1');
                window.localStorage.removeItem('__rwtest');
                ok = true;
            } catch (e) { ok = false; }
            return {
                available: ok,
                read: function () {
                    if (!ok) return null;
                    try { return JSON.parse(window.localStorage.getItem(STORE_KEY)); }
                    catch (e) { return null; }
                },
                write: function (o) {
                    if (!ok) return false;
                    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(o)); return true; }
                    catch (e) { return false; }
                },
                clear: function () {
                    if (!ok) return;
                    try { window.localStorage.removeItem(STORE_KEY); } catch (e) {}
                }
            };
        })();

        /* ค่าเริ่มต้นจากโรงงาน — ต้องตรงกับที่ประกาศไว้ใน useState เดิม */
        const DEFAULTS = {
            soil: { gamma_c: 1900, gamma_sat: 2100, phi_backfill: 30, phi_base: 35 },
            base: { q_allow: 8000 },
            surcharge: 500,
            designLength: 1.0,
            geom: { H: 2.0, C: 0.0, D: 0.6, G: 0.25, F: 2.0, T1: 0.3, waterDepth: 1.5 },
            pressureMode: 'auto',
            useUplift: true,
            upliftMode: 'full',
            fsOtReq: 2.0,                 /* [ข.2] เดิม 1.5 ตำราส่วนใหญ่ใช้ 2.0 สำหรับดินถมไม่มีแรงยึดเกาะ */
            fsSlideReq: 1.5,
            /* [ข.1][ข.2] ตัวเลือกสมมติฐาน ค่าเริ่มต้นเป็นฝั่งปลอดภัย (รุ่นก่อนใช้ deltaRatio 1, otMethod 'subtract') */
            /* [ข.4] bearingIncl: ตัวคูณแรงเอียงสำหรับตรวจแรงแบกทาน 'gamma' (ค่าเริ่มต้น) / 'q' / 'none' (รุ่นก่อน) */
            safety: { deltaRatio: 2 / 3, adhesion: 0, otMethod: 'add', bearingIncl: 'gamma' },
            /* ข้อมูลโครงการสำหรับหัวรายงานและช่องลงนาม */
            project: { name: '', by: '', checker: '' },
            gamma_conc: 2400,
            pile: { usePiles: true, designMode: 'full', spacingL: 2.0,
                    allowComp: 35000, allowTen: 10500, allowShear: 2500 },
            pileRows: [0.4, 2.1],
            pileType: 'sq26',
            /* [PR] พารามิเตอร์โหมด Piled Raft — ป้อนเป็น "การทรุดตัว" ซึ่งวัดได้จริง
               แล้วโปรแกรมแปลงเป็นความแข็ง (stiffness) ให้เอง */
            raft: {
                sSoil: 25,        // มม. การทรุดตัวของดินเมื่อรับ q_allow เต็ม
                sPile: 6,         // มม. การทรุดตัวของเข็มที่แรงใช้งาน (จาก static load test)
                sLimit: 25,       // มม. ขีดจำกัดการทรุดตัวที่ยอมรับได้
                robust: 1.0,      // ตัวคูณกำลังที่ยอมให้ในกรณีดินไม่ช่วย
                contactOK: false  // ยืนยันว่าฐานสัมผัสดินจริงตลอดอายุใช้งาน
            },
            lat: { enabled: true, useForCheck: true, soilType: 'clay', cu: 2.5,
                   sandDensity: 'medium', phiLat: 30, fixity: 'fixed', yLimit: 6,
                   fsBroms: 2.5, pMult: 1.0, D: 0.26, di: 0, shape: 'square',
                   Lpile: 20, fcPile: 350, fpe: 50, eiFactor: 0.5, muFactor: 1.6,
                   crackEI: 'gross' }   /* [ข.3] ตรวจแตกร้าวด้วย EI หน้าตัดเต็ม (รุ่นก่อนใช้ EI แตกร้าว) */
        };

        /* อ่านค่าที่บันทึกไว้ ตรวจความถูกต้องทีละ field
           field ที่หายหรือชนิดผิด จะถอยไปใช้ค่าเริ่มต้นเสมอ ไม่ทำให้โปรแกรมพัง */
        const SAVED = (function () {
            var raw = store.read();
            if (!raw || raw.v !== SCHEMA || !raw.d || typeof raw.d !== 'object') return null;
            return raw;
        })();

        /* ตัวเลือกที่ยอมรับได้ของช่องแบบข้อความ ค่าอื่นจะถอยไปใช้ค่าเริ่มต้น */
        const ENUMS = {
            'pressureMode':    ['auto', 'ka', 'k0'],
            'upliftMode':      ['full', 'seepage'],
            'pileType':        ['sq22', 'sq26', 'sq30', 'sq40', 'spun30', 'custom'],
            'pile.designMode': ['full', 'raft'],
            'lat.soilType':    ['clay', 'sand'],
            'lat.sandDensity': ['loose', 'medium', 'dense'],
            'lat.fixity':      ['fixed', 'free'],
            'lat.shape':       ['square', 'circle'],
            'lat.crackEI':     ['gross', 'cracked'],
            'safety.otMethod': ['add', 'subtract'],
            'safety.bearingIncl': ['gamma', 'q', 'none']
        };
        const okEnum = function (path, x) {
            return !ENUMS[path] || ENUMS[path].indexOf(x) >= 0;
        };

        /* รวม object ซ้อนแบบตรวจชนิดทีละ field ยึดชนิดตาม DEFAULTS
           ค่าที่ชนิดผิด (เช่น H เป็นสตริง "2") หรือไม่อยู่ในตัวเลือก จะใช้ค่าเริ่มต้นแทน
           field ที่ไม่มีใน DEFAULTS จะถูกทิ้ง */
        const mergeTyped = function (def, v, path) {
            var out = Object.assign({}, def);
            Object.keys(def).forEach(function (k) {
                var d = def[k], x = v ? v[k] : undefined;
                if (typeof d === 'number') out[k] = (typeof x === 'number' && isFinite(x)) ? x : d;
                else if (typeof d === 'boolean') out[k] = typeof x === 'boolean' ? x : d;
                else if (typeof d === 'string') out[k] = (typeof x === 'string' && okEnum(path + '.' + k, x)) ? x : d;
            });
            return out;
        };

        /* ตรวจค่าของ field ระดับบนสุดหนึ่งตัว ใช้ทั้งตอนโหลดจาก localStorage และตอนนำเข้า JSON */
        const sanitizeField = function (key, v) {
            var def = DEFAULTS[key];
            if (v === undefined || v === null) return def;
            if (Array.isArray(def)) {
                if (!Array.isArray(v)) return def;
                var arr = v.filter(function (x) { return typeof x === 'number' && isFinite(x); });
                return arr.length ? arr : def;
            }
            if (typeof def === 'object') {
                if (typeof v !== 'object' || Array.isArray(v)) return def;
                return mergeTyped(def, v, key);   // เติม field ใหม่ที่เพิ่มมาทีหลัง และตรวจชนิด
            }
            if (typeof def === 'number') return (typeof v === 'number' && isFinite(v)) ? v : def;
            if (typeof def === 'boolean') return typeof v === 'boolean' ? v : def;
            return (typeof v === 'string' && okEnum(key, v)) ? v : def;
        };

        const pick = function (key) {
            return sanitizeField(key, SAVED ? SAVED.d[key] : undefined);
        };

        /* ═══════════════════════════════════════════════════════════════════
           ส่งออกรายงานเป็นไฟล์ Word (.doc)
           ใช้วิธี HTML-in-Word ซึ่ง Word เปิดและแก้ไขต่อได้ ไม่ต้องพึ่ง library ภายนอก
           สามเรื่องที่ต้องแปลงก่อน มิฉะนั้นไฟล์จะออกมาว่างเปล่า:
             1) SVG  -> PNG      Word นำเข้า SVG ในไฟล์ HTML ไม่ได้
             2) class ของ Tailwind -> inline style   เพราะ CSS จาก CDN ไม่ได้ไปด้วย
             3) input/select -> ข้อความ   ไม่งั้นจะกลายเป็นช่องกรอกเปล่าใน Word
           ═══════════════════════════════════════════════════════════════════ */
        const WORD_COLORS = {
            emerald: ['#047857', '#d1fae5'], rose: ['#be123c', '#ffe4e6'],
            amber:   ['#b45309', '#fef3c7'], sky:  ['#0369a1', '#e0f2fe'],
            cyan:    ['#0e7490', '#cffafe'], indigo: ['#4338ca', '#eef2ff'],
            blue:    ['#1d4ed8', '#dbeafe'], slate: ['#334155', '#f1f5f9'],
            purple:  ['#7e22ce', '#f3e8ff'], violet: ['#6d28d9', '#ede9fe'],
            orange:  ['#c2410c', '#ffedd5'], red:  ['#b91c1c', '#fee2e2'],
            green:   ['#15803d', '#dcfce7'], teal: ['#0f766e', '#ccfbf1']
        };
        const WORD_SIZES = { 'text-4xl': '22pt', 'text-3xl': '19pt', 'text-2xl': '16pt',
                             'text-xl': '14pt', 'text-lg': '13pt', 'text-base': '11pt',
                             'text-sm': '10pt', 'text-xs': '9pt' };

        const WORD_CSS =
            '@page WordSection1 { size:21.0cm 29.7cm; margin:1.4cm 1.4cm 1.6cm 1.4cm; }' +
            'div.WordSection1 { page:WordSection1; }' +
            "body,div,span,td,th,li,p,h1,h2,h3,h4 { font-family:'TH Sarabun New','Sarabun','Leelawadee UI','Tahoma',sans-serif; }" +
            'body { font-size:11pt; color:#1e293b; line-height:1.3; }' +
            'h1 { font-size:18pt; margin:0 0 4pt; } h2 { font-size:14pt; margin:0 0 4pt; }' +
            'h3 { font-size:13pt; margin:10pt 0 4pt; } h4 { font-size:12pt; margin:8pt 0 3pt; }' +
            'table { border-collapse:collapse; width:100%; margin:5pt 0; font-size:10pt; }' +
            'th,td { border:0.5pt solid #94a3b8; padding:3pt 5pt; vertical-align:top; }' +
            'th { background:#e2e8f0; font-weight:bold; }' +
            'img { max-width:17cm; height:auto; }' +
            'ul { margin:3pt 0; padding-left:16pt; } li { margin:1pt 0; }' +
            'sub { font-size:8pt; } hr { border:none; border-top:0.5pt solid #cbd5e1; }';

        /* แปลง SVG หนึ่งตัวเป็นรูป PNG (คืน null ถ้าทำไม่ได้ จะได้ข้ามไปโดยไม่พังทั้งไฟล์) */
        const svgToPng = function (svg, w, h) {
            return new Promise(function (resolve) {
                try {
                    var c2 = svg.cloneNode(true);
                    c2.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
                    c2.setAttribute('width', w);
                    c2.setAttribute('height', h);
                    c2.setAttribute('font-family', "'Sarabun','Leelawadee UI','Tahoma',sans-serif");
                    var xml = new XMLSerializer().serializeToString(c2);
                    var img = new Image();
                    img.onload = function () {
                        try {
                            var cv = document.createElement('canvas');
                            cv.width = w * 2; cv.height = h * 2;
                            var ctx = cv.getContext('2d');
                            ctx.fillStyle = '#ffffff';
                            ctx.fillRect(0, 0, cv.width, cv.height);
                            ctx.drawImage(img, 0, 0, cv.width, cv.height);
                            resolve(cv.toDataURL('image/png'));
                        } catch (e) { resolve(null); }
                    };
                    img.onerror = function () { resolve(null); };
                    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
                } catch (e) { resolve(null); }
            });
        };

        /* แปลง class ของ Tailwind ที่มีความหมายเป็น inline style แล้วทิ้ง class */
        const wordStyle = function (root) {
            var list = Array.prototype.slice.call(root.querySelectorAll('*'));
            list.forEach(function (el) {
                var c = el.getAttribute('class');
                if (c === null) return;
                var st = [];
                var mT = c.match(/(?:^|\s)text-([a-z]+)-\d{3}/);
                if (mT && WORD_COLORS[mT[1]]) st.push('color:' + WORD_COLORS[mT[1]][0]);
                var mB = c.match(/(?:^|\s)bg-([a-z]+)-\d{2,3}/);
                if (mB && WORD_COLORS[mB[1]]) st.push('background:' + WORD_COLORS[mB[1]][1]);
                for (var k in WORD_SIZES) {
                    if (new RegExp('(?:^|\\s)' + k + '(?:\\s|$)').test(c)) { st.push('font-size:' + WORD_SIZES[k]); break; }
                }
                if (/font-bold|font-semibold/.test(c)) st.push('font-weight:bold');
                if (/(?:^|\s)text-center(?:\s|$)/.test(c)) st.push('text-align:center');
                if (/(?:^|\s)text-right(?:\s|$)/.test(c)) st.push('text-align:right');
                if (/(?:^|\s)border(?:\s|$)|border-[0-9]/.test(c)) st.push('border:0.5pt solid #cbd5e1;padding:3pt');
                if (st.length) el.setAttribute('style', (el.getAttribute('style') || '') + ';' + st.join(';'));
                el.removeAttribute('class');
            });
        };

        /* ═══════════════════════════════════════════════════════════════════
           ที่มาของสมการทุกตัวที่ใช้ในโปรแกรม เพื่อการตรวจสอบย้อนกลับ
           รหัส R = มาจากทฤษฎี/มาตรฐานที่ตีพิมพ์
           รหัส J = ดุลพินิจของผู้พัฒนาโปรแกรม ไม่ใช่ข้อกำหนดจากมาตรฐาน
           ═══════════════════════════════════════════════════════════════════ */
        const REFS = {
            R1:  ['K\u2090 = tan\u00B2(45 - \u03C6/2)', 'Rankine (1857) ทฤษฎีแรงดันดินรุก',
                  'สมมติ: หลังกำแพงตั้งฉาก ผิวดินถมราบ ไม่คิดแรงเสียดทานระหว่างดินกับผนัง'],
            R2:  ['K\u2080 = 1 - sin \u03C6', 'Jaky (1944)',
                  'ใช้กับดินอัดตัวปกติ (normally consolidated) กำแพงที่ถูกยึดไม่ให้ขยับ'],
            R3:  ['K\u209A = tan\u00B2(45 + \u03C6/2)', 'Rankine แรงดันดินด้านรับ',
                  'ใช้เฉพาะในสมการ Broms สำหรับดินทราย ไม่ได้ใช้เป็นแรงต้านการลื่นไถล'],
            R4:  ["\u03B3' = \u03B3_sat - \u03B3_w", 'Terzaghi (1925) หลักหน่วยแรงประสิทธิผล',
                  'ใช้กับแรงดันดินใต้ระดับน้ำ โดยคิดแรงดันน้ำแยกออกมาต่างหาก'],
            R5:  ['p = K \u00D7 \u03B3 \u00D7 z', 'Rankine การกระจายแรงดันเชิงเส้นตามความลึก',
                  'แรงดันเพิ่มเชิงเส้นตามความลึก ให้แผนภาพรูปสามเหลี่ยม'],
            R6:  ['p = K \u00D7 q', 'แรงดันจากน้ำหนักบรรทุกจรสม่ำเสมอ',
                  'Surcharge สม่ำเสมอให้แรงดันคงที่ตลอดความลึก แผนภาพรูปสี่เหลี่ยม'],
            R7:  ['u = \u03B3_w \u00D7 h', 'แรงดันน้ำสถิต',
                  'ไม่ขึ้นกับชนิดดิน คิดแยกจากแรงดันดินประสิทธิผล'],
            R8:  ['U = \u00BD(u_toe + u_heel) \u00D7 B \u00D7 L', 'USACE EM 1110-2-2502 แนวปฏิบัติกำแพงกันดิน',
                  'บังคับเมื่อใช้ \u03B3_sat คิดน้ำหนักดิน มิฉะนั้นเป็นการนับน้ำหนักน้ำเป็นแรงต้าน'],
            R9:  ['F.S._OT = \u03A3M_R / (\u03A3M_O + M_U)', 'Das, Principles of Foundation Engineering ; USACE EM 1110-2-2502',
                  'โมเมนต์รอบจุด Toe หน้าสุดของฐานราก แรงยกใต้ฐานคิดเป็นโมเมนต์พลิก (ค่าเริ่มต้น) เลือกวิธีหักจากโมเมนต์ต้านแบบรุ่นก่อนได้ ซึ่งให้ F.S. สูงกว่า'],
            R10: ['F.S._Slide = (f \u00D7 \u03A3V + c_a \u00D7 B_eff \u00D7 L) / \u03A3P ; f = tan \u03B4', 'Das / Bowles',
                  'ค่าเริ่มต้น \u03B4 = \u2154\u03C6_base และ c_a = 0 ไม่คิดแรงดันดินด้านรับ (รุ่นก่อนใช้ \u03B4 = \u03C6_base ซึ่งไม่อยู่ฝั่งปลอดภัย)'],
            R11: ['X\u0304 = (\u03A3M_R - \u03A3M_O) / \u03A3V', 'สมดุลสถิตยศาสตร์',
                  'ตำแหน่งที่แนวแรงลัพธ์ตัดผ่านระดับก้นฐานราก'],
            R12: ['q = V/(B\u00D7L) \u00D7 (1 \u00B1 6|e|/B)', 'สูตรหน่วยแรงรวมแรงตามแกนกับโมเมนต์ดัด (Navier)',
                  'ใช้ได้เฉพาะเมื่อหน้าฐานสัมผัสดินเต็มความกว้าง คือ q_min \u2265 0'],
            R13: ['|e| \u2264 B/6', 'กฎ Middle-third',
                  'ได้จากเงื่อนไข q_min \u2265 0 ในสมการ R12 ไม่ใช่กฎที่ตั้งขึ้นลอย ๆ'],
            R14: ['q_max = 2V / (3 \u00D7 a \u00D7 L)', 'การกระจายแรงแบบสามเหลี่ยม เมื่อหลุด Middle-third',
                  'จากสมดุลแรงและโมเมนต์ของแผนภาพสามเหลี่ยม ที่ e = B/6 ให้ค่าเท่ากับ R12 พอดี'],
            R15: ["B' = B - 2|e|", 'Meyerhof (1953) ความกว้างประสิทธิผล',
                  "แรงเยื้องศูนย์ถือว่ากระจายสม่ำเสมอบนความกว้าง B' ใช้คู่กับตัวคูณแรงเอียงในการตรวจแรงแบกทาน (R32)"],
            R16: ['P\u1D62 = V/N \u00B1 M \u00D7 d\u1D62 / \u03A3d\u00B2', 'Bowles, Foundation Analysis and Design (elastic center)',
                  'สมมติฐานรากแกร่งและเสาเข็มทุกต้นมีความแข็งเท่ากัน โมเมนต์ต้องอ้างอิง CG กลุ่มเสาเข็ม'],
            R17: ['\u03A3V = k_s\u00B7S_L\u00B7\u222Bw dx + \u03A3(K_p\u00B7w(x\u1D62))', 'Poulos (2001) Géotechnique 51(2) วิธีระดับ 2 (plate on springs)',
                  'แบ่งแรงด้วยความแข็งและเงื่อนไขการเคลื่อนตัวที่ต้องเท่ากัน ไม่ใช่ด้วยกำลัง'],
            R18: ['k_s = โมดูลัสปฏิกิริยาของดิน', 'Terzaghi (1955) Evaluation of coefficients of subgrade reaction',
                  'ไม่ใช่คุณสมบัติของดินล้วน ขึ้นกับขนาดและรูปร่างของพื้นที่รับแรงด้วย'],
            R19: ['แนวคิดฐานรากร่วมดิน-เสาเข็ม', 'Burland, Broms & de Mello (1977) ; Randolph (1994) ; Katzenbach (CPRF)',
                  'เสาเข็มทำหน้าที่ลดการทรุดตัว โดยฐานรากยังรับแรงร่วมด้วย'],
            R20: ['\u03B2 = (k / 4EI)^0.25', 'Hetényi (1946) Beams on Elastic Foundation',
                  'ค่าคงที่ของระบบคาน-ฐานยืดหยุ่น ส่วนกลับคือระยะยาวลักษณะ'],
            R21: ['หัวยึดแน่น: y = H\u03B2/k , M = H/(2\u03B2)', 'Hetényi (1946) คานกึ่งอนันต์ปลายบังคับไม่ให้หมุน',
                  'โมเมนต์สูงสุดอยู่ที่หัวเข็ม'],
            R22: ['หัวหมุนได้: y = 2H\u03B2/k , M_max = 0.322H/\u03B2', 'Hetényi (1946) คานกึ่งอนันต์ปลายอิสระ',
                  'โมเมนต์สูงสุดอยู่ที่ความลึก \u03C0/(4\u03B2) โก่งเป็นสองเท่าของหัวยึดแน่น'],
            R23: ['k = 67 c_u', 'Davisson (1970)',
                  'โมดูลัสปฏิกิริยาด้านข้างของดินเหนียว ถือว่าคงที่ตามความลึก'],
            R24: ['T = (EI / n_h)^0.2 ; y = 0.93HT\u00B3/EI', 'Reese & Matlock (1956)',
                  'สำหรับดินทรายที่โมดูลัสเพิ่มเชิงเส้นตามความลึก หัวหมุนได้ใช้ 2.43 แทน 0.93'],
            R25: ['ค่า n_h ตามความแน่นของทราย', 'Terzaghi (1955) / Reese',
                  'หลวม 2200 ปานกลาง 6600 แน่น 17600 kN/m\u00B3 ค่าจมน้ำราวครึ่งหนึ่ง'],
            R26: ['n\u00B7M_y = H(1.5D + 0.5f) ; f = H/(9c_u D)', 'Broms (1964a) Lateral resistance of piles in cohesive soils, JSMFD ASCE',
                  'p_u = 9c_u D ที่ความลึกเกิน 1.5D  n = 1 หัวหมุนได้, n = 2 หัวยึดแน่น'],
            R27: ["n\u00B7M_y = H(e + 0.67f) ; f = 0.82\u221A(H/(K_p\u03B3'D))", 'Broms (1964b) Lateral resistance of piles in cohesionless soils, JSMFD ASCE',
                  "p_u = 3K_p\u03B3'Dz เพิ่มเชิงเส้นตามความลึก"],
            R28: ['เกณฑ์เข็มยาว \u03B2L \u2265 2.5 หรือ L/T \u2265 4', 'Broms (1964a, 1964b)',
                  'ถ้าไม่เข้าเกณฑ์ต้องใช้สมการเข็มสั้นซึ่งวิบัติแบบหมุนทั้งต้น'],
            R29: ["E_c = 4700\u221Af'c (MPa)", 'ACI 318',
                  'โมดูลัสยืดหยุ่นของคอนกรีตน้ำหนักปกติ'],
            R30: ["f_r = 0.62\u221Af'c (MPa)", 'ACI 318 modulus of rupture',
                  'หน่วยแรงดึงที่ผิวคอนกรีตซึ่งทำให้เริ่มแตกร้าว'],
            R31: ['M_cr = (f_r + f_pe) \u00D7 Z', 'คอนกรีตอัดแรง หลักการซ้อนทับหน่วยแรง',
                  'แรงอัดคงค้างช่วยเลื่อนจุดแตกร้าวออกไป'],
            R32: ['i_q = (1 - \u03B8/90\u00B0)\u00B2 ; i_\u03B3 = (1 - \u03B8/\u03C6)\u00B2 ; \u03B8 = atan(\u03A3P/\u03A3V)', 'Meyerhof (1963) ; Hanna & Meyerhof (1981) ; Das, Principles of Foundation Engineering',
                  "ตัวคูณลดกำลังแบกทานเมื่อแรงลัพธ์เอียง ค่าเริ่มต้นใช้ i_\u03B3 ซึ่งต่ำกว่า i_q เสมอเมื่อ \u03C6 < 90\u00B0 (ฝั่งปลอดภัย) ตรวจ q' = \u03A3V/(B'L) \u2264 i \u00D7 q_allow"],
            J1:  ['กรณีตรวจความทนทาน k_s = 0', 'ดุลพินิจของผู้พัฒนา',
                  'แนวปฏิบัติ CPRF กำหนดเพียงว่ากำลังประลัยรวมต้องพอ ไม่ได้บังคับว่าเข็มลำพังต้องรับไหว ข้อนี้จึงเข้มกว่ามาตรฐาน ปรับได้ด้วยตัวคูณ Robustness'],
            J2:  ['หารแรงเสียดทานด้วย F.S. ก่อนนำมาบวก', 'ดุลพินิจของผู้พัฒนา',
                  'เพื่อไม่ให้ผสมค่าประลัย (แรงเสียดทาน) กับค่าใช้งาน (กำลังด้านข้างของเข็ม) ในสมการเดียวกัน'],
            J3:  ['k_s = q_allow \u00F7 s_soil', 'ดุลพินิจของผู้พัฒนา (ประมาณเชิงปฏิบัติ)',
                  'วิธีที่เข้มงวดกว่าคือหาจาก E_s ของดินโดยตรง หรือจาก plate load test ที่แก้ผลของขนาดฐานแล้ว'],
            J4:  ['ตรวจ 2 กรณีบรรทุก LC1 / LC2', 'ดุลพินิจของผู้พัฒนา',
                  'น้ำหนักจรหายไปเมื่อไหร่ก็ได้ จึงไม่ควรพึ่งเป็นแรงต้าน มาตรฐานบางฉบับกำหนดชุดกรณีบรรทุกต่างจากนี้'],
            J5:  ['M_u \u2248 1.6 \u00D7 M_cr', 'ดุลพินิจของผู้พัฒนา (ค่าเริ่มต้น)',
                  'ควรใช้ค่าจริงจากผู้ผลิตเสาเข็ม ปรับตัวคูณได้ในหน้าพารามิเตอร์'],
            J6:  ['แรงเฉือนกระจายเท่ากันทุกเข็ม', 'ดุลพินิจของผู้พัฒนา (การลดรูป)',
                  'ไม่คิดสติฟเนสด้านข้างที่ต่างกันและโมเมนต์ที่หัวเข็ม การวิเคราะห์ p-y จะให้ผลละเอียดกว่า']
        };

        const fmtTime = function (ms) {
            try {
                var d = new Date(ms);
                var p = function (n) { return (n < 10 ? '0' : '') + n; };
                return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
            } catch (e) { return '-'; }
        };

        /* ⚠ ข้อจำกัดสำคัญ: หน้านี้แปล JSX ด้วย babel-standalone@6 ในเบราว์เซอร์
           ห้ามใช้ไวยากรณ์เหล่านี้ มิฉะนั้นจะได้หน้าขาวทันที (Unexpected token):
             - JSX Fragment แบบย่อ  <> ... </>     ให้ใช้ <span> หรือ <React.Fragment> แทน
             - Optional chaining  a?.b             ให้ใช้ a && a.b
             - Nullish coalescing  a ?? b          ให้ใช้ a != null ? a : b
             - async / await, exponent **, optional catch binding
           ทดสอบก่อน deploy ทุกครั้งด้วย babel-standalone@6 ไม่ใช่ Babel 7 */

        /* ═══ บันทึกการแก้ไข ═══════════════════════════════════════════════════
           v2.0 — แก้ไขประเด็นวิกฤตทางวิศวกรรม 6 ข้อ
             [C1] เพิ่มแรงดันน้ำยกใต้ฐานราก (Uplift) ซึ่งเดิมไม่ได้คิดเลย
             [C2] เปลี่ยนเป็นการกระจายแรงแบบสามเหลี่ยมเมื่อ |e| > B/6
             [C3] ใช้ |e| ในสูตร q_max ป้องกัน q_max/q_min สลับกันเมื่อ e เป็นลบ
             [C4] เพิ่มตัวเลือก K0 (At-rest) และสลับอัตโนมัติเมื่อใช้เสาเข็ม
             [C5] เปลี่ยน default เป็น Full Load และแก้จุดอ้างอิงโมเมนต์ของโหมด Excess
             [C6] ตรวจสอบ 2 กรณีบรรทุก (Surcharge จรเป็น/ไม่เป็นแรงต้าน)
           พ่วง: [M2] ปิดระดับน้ำได้จริง  [M3] gamma_concrete เป็นค่ากรอกได้
           v2.1 — เพิ่มโมดูลตรวจแรงด้านข้างของเสาเข็ม (Broms + เกณฑ์ระยะโก่ง + M_cr)
                  พร้อมช่องกรอก c_u และให้ค่าที่คำนวณได้คุม allowShear อัตโนมัติ
           v2.2 — แก้บั๊ก: ป้ายตรวจแรงเฉือนอ่าน pile.allowShear แต่เงื่อนไขใช้ shearCap
                  ทำให้ขึ้นข้อความขัดแย้งเช่น "<= 0 (ผ่าน)" ตอนนี้ทุกจุดอ้าง calc.shearCap
                  และกำลัง <= 0 ถือว่าไม่ผ่าน (เดิมเป็น 0 <= 0 = ผ่าน)
           v2.3 — บันทึกพารามิเตอร์ล่าสุดลง localStorage อัตโนมัติ + ส่งออก/นำเข้าไฟล์ JSON
                  + ปุ่มกลับไปใช้ค่าเริ่มต้น ทุกจุดที่อ่านค่าเก่ามีการตรวจชนิดข้อมูลทีละ field
                  ข้อมูลเสียหรือ schema ไม่ตรงจะถอยไปใช้ค่าเริ่มต้นแทนที่จะทำให้โปรแกรมพัง
           v2.4 — หน้าสรุปสลับไปแสดงผลของเสาเข็มเป็นหลักเมื่อเปิดใช้ระบบฐานรากเสาเข็ม
                  โดยผลของดินเดิมถูกลดระดับเป็นข้อมูลอ้างอิง (โหมด Full Load)
                + ปุ่มส่งออกรายงานเป็นไฟล์ Word (.doc) แปลง SVG เป็น PNG และแปลง
                  class ของ Tailwind เป็น inline style เพื่อให้ Word แสดงผลได้
           v3.0 — ยกเลิกโหมด Excess Forces เปลี่ยนเป็นโหมด Piled Raft ที่ถูกต้อง
                  แบ่งแรงด้วยความแข็ง (displacement compatibility) แทนการลบกำลังกัน
                  แก้ระบบสมการ 2x2 ของแผ่นแกร่งบนสปริง พร้อมวนซ้ำเงื่อนไขดินไม่รับแรงดึง
                  รันคู่กับกรณี ks = 0 (ดินหลุดจากใต้ฐาน) เสมอ ต้องผ่านทั้งสองกรณี
                  ตรวจสอบแล้วว่า solveRaft(ks=0) ให้ผลตรงกับสูตร elastic center เดิมทุกหลัก
           v3.1 — เขียนอภิธานศัพท์ในแท็บคู่มือใหม่ทั้งหมด 13 หมวด 115 รายการ
                  ครอบคลุมตัวแปรและพารามิเตอร์ทุกตัวที่โปรแกรมใช้จริง
           v3.2 — [PR-H] แก้ความไม่สอดคล้อง: โหมด Piled Raft แบ่งแรงแนวดิ่งให้ดินช่วยรับ
                  แต่แนวราบยังให้เสาเข็มรับ 100% ทั้งที่ก้นฐานมีแรงกด F_soil อยู่จริง
                  จึงต้องมีแรงเสียดทาน f x F_soil ช่วยด้วย (ใช้ F_soil ไม่ใช่ SumV)
                  หารด้วย F.S. ลื่นไถลก่อนใช้ เพราะเป็นค่าประลัย และรันกรณีทนทาน
                  (ไม่มีเสียดทาน เข็มรับทั้งหมด) คู่กันเสมอ ต้องผ่านทั้งสองกรณี
                  โหมด Full Load ไม่คิดเสียดทานเหมือนเดิม เพราะสมมติว่าดินไม่รับแรงกด
           v3.3 — เรียงลำดับรายการคำนวณเสาเข็มใหม่เป็น 7-8 ขั้น ตามลำดับที่มาของผลลัพธ์
                  แก้ปัญหาเดิมที่แสดงผลลัพธ์ก่อนแล้วค่อยอธิบายวิธีได้มา และแก้จุดที่
                  โหมด Piled Raft แสดงสูตร elastic center ทั้งที่ไม่ได้ใช้สูตรนั้น
                  เพิ่มตารางแสดง w(x) ของแต่ละแถว และการตรวจสมดุล เสาเข็ม + ดิน = V
           v3.4 — แก้บั๊กป้ายผลตรวจ: เงื่อนไขตรวจสองกรณี (ออกแบบ + ทนทาน) แต่ป้าย
                  พิมพ์ค่าพิกัดคู่กับตัวเลขกรณีออกแบบเท่านั้น ทำให้ขึ้นข้อความขัดแย้ง
                  เช่น แสดง 6041 แต่เขียนว่า "> 6200" ทั้งที่ที่ไม่ผ่านคือกรณีทนทาน 6476
                  ตอนนี้ทุกป้ายใช้ checkResult() ที่ระบุว่ากรณีไหนไม่ผ่านพร้อมตัวเลขจริง
                  และการตรวจลื่นไถลระดับระบบแสดงทั้งสองกรณีคู่กัน
           v3.5 — แสดงการแบ่งแรงระหว่างดินกับเสาเข็มแบบรายการต่อรายการ
                  ขั้นที่ 4 แยกเป็น 4.1 ที่มาของ F_soil (จาก q ที่ขอบทั้งสอง x พื้นที่คางหมู)
                  4.2 แรงในเข็มแต่ละแถวพร้อมการแทนค่า และ 4.3 ตารางสรุปสัดส่วน + แถบภาพ
                  พร้อมการตรวจสมดุลว่า ดิน + เข็มทุกต้น = V ที่รับมาจากขั้นที่ 1
                  ขั้นที่ 6 ปรับตารางแนวราบให้อยู่ในรูปแบบเดียวกัน
           v3.6 — ตรวจสอบรอบใหม่ พบและแก้: หน้าแรงแบกทานแสดงผล Middle-third ของ
                  กรณีที่คุม q เท่านั้น ขณะที่หน้าสรุปตรวจทั้งสองกรณี (พบ 6 ชุดพารามิเตอร์
                  ที่ให้ข้อสรุปขัดกัน) และการ์ดเยื้องศูนย์แสดง |e| ของกรณีคุม q คู่กับป้าย
                  ที่ตัดสินจากทั้งสองกรณี ตอนนี้ทั้งสองจุดแสดงทุกกรณีบรรทุกและสรุปตรงกัน
                + ตาราง REFS ที่มาของสมการ 37 รายการ แยก R (ทฤษฎีที่ตีพิมพ์) กับ
                  J (ดุลพินิจของผู้พัฒนา ไม่ใช่ข้อกำหนดจากมาตรฐาน) พร้อมป้ายอ้างอิง
                  ฝังท้ายสูตร 25 จุด ชี้เมาส์ดูที่มาและข้อจำกัดได้
                + ตรวจสมดุลโมเมนต์ของ Piled Raft เพิ่ม (ไม่เคยตรวจมาก่อน) ผ่านที่ 1e-4
           v3.7 — แก้ป้ายอ้างอิงทับตัวหนังสือ: 7 จุดถูกวางหลังแท็กปิดทำให้หลุดออกนอก
                  container (กรณี th เบราว์เซอร์ยกออกนอกตาราง) และเปลี่ยนจาก sup ที่มี
                  padding ล้นกรอบบรรทัด เป็น inline-block align-middle leading-none
                + ขั้นที่ 3 แสดงวิธีแก้สมการเต็ม 7 ข้อย่อย ตั้งแต่ประกาศตัวแปร ประกอบ
                  เมทริกซ์ 2x2 ทีละสัมประสิทธิ์ จนถึงกฎของคราเมอร์และการวนซ้ำ
                + ขั้นที่ 8 Broms เพิ่มบล็อกประกาศตัวแปรและคอลัมน์แทนค่าของทั้ง 3 กลไก
                + ตารางแรงผลักและแรงต้าน เพิ่มบรรทัดแทนค่าใต้สูตรทุกแถว
                  รูปแบบมาตรฐาน: ประกาศตัวแปร -> สมการ -> แทนค่า -> ผลลัพธ์
           v3.8 — แก้การอ้างอิงข้ามข้อที่ชี้ไปยังตัวเลขที่ไม่มีอยู่จริง: ข้อ 6 อ้างว่า
                  F_soil "จากข้อ 4.1" แต่สองข้อนี้ใช้คนละกรณีบรรทุก (4.1 ใช้กรณีที่
                  ทรุดตัวมากสุด ส่วน 6 ใช้กรณีที่ดินรับแรงกดน้อยสุดซึ่งวิกฤตต่อการลื่นไถล)
                  แก้โดยเพิ่มตาราง F_soil ของทุกกรณีบรรทุกในข้อ 4.1 พร้อมคอลัมน์ "ใช้ในข้อ"
                  ระบุกรณีบรรทุกในทุกป้ายอ้างอิงข้ามข้อ และปรับทศนิยมให้ตรงกันทุกจุด
        ════════════════════════════════════════════════════════════════════ */
        const APP_VERSION = 'v3.8 (ตรวจย้อนกลับข้ามข้อได้ครบ)';

        const Fraction = ({ top, bottom }) => (
            <div className="inline-flex flex-col items-center justify-center align-middle mx-1" style={{ verticalAlign: 'middle' }}>
                <span className="border-b border-slate-400 pb-0.5 px-1 leading-none">{top}</span>
                <span className="pt-0.5 px-1 leading-none">{bottom}</span>
            </div>
        );

        const StepBox = ({ title, children, className="" }) => (
            <div className={`bg-slate-50 border border-slate-200 rounded-lg p-5 print:p-3 mb-5 print:mb-3 print:break-inside-avoid shadow-sm ${className}`}>
                <h4 className="font-bold text-slate-700 mb-3 print:mb-1 border-b border-slate-200 pb-2 print:pb-1 print:text-sm">{title}</h4>
                <div className="text-slate-600 text-sm print:text-[13px] overflow-x-auto overflow-y-hidden">{children}</div>
            </div>
        );

        const Badge = ({ condition, textTrue = "ผ่าน", textFalse = "ไม่ผ่าน" }) => (
            <span className={`px-2 py-1 rounded text-xs font-semibold ${condition ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                {condition ? textTrue : textFalse}
            </span>
        );

        const Sub = ({ text }) => <sub>{text}</sub>;

        /* ═══ ช่องกรอกตัวเลข ═══
           เก็บสิ่งที่พิมพ์เป็นข้อความระหว่างพิมพ์ ส่งค่าออกไปเฉพาะเมื่อเป็นตัวเลขที่ใช้ได้
           จึงลบช่องจนว่าง พิมพ์ "-" หรือ "0." ได้โดยไม่ถูกแทนด้วย 0 หรือ 1
           เมื่อออกจากช่อง ถ้าข้อความใช้ไม่ได้ จะกลับไปแสดงค่าล่าสุดที่ใช้ได้
           min / minExclusive ใช้กับช่องที่ต้องเป็นบวก เช่น L และ S_L
           onChange ได้รับ { target: { value } } เพื่อให้ใช้กับ handler เดิมได้ */
        const NumInput = ({ value, onChange, className, step, min, minExclusive, title }) => {
            const [text, setText] = useState(String(value));
            const [focused, setFocused] = useState(false);
            useEffect(() => { if (!focused) setText(String(value)); }, [value, focused]);
            const accept = (s) => {
                const str = String(s).trim();
                if (str === '' || str === '-' || str === '.' || str === '-.') return null;
                const n = Number(str);
                if (!isFinite(n)) return null;
                if (min !== undefined && (minExclusive ? n <= min : n < min)) return null;
                return n;
            };
            return (
                <input type="number" step={step || '0.01'} className={className} title={title}
                    value={focused ? text : String(value)}
                    onFocus={() => { setFocused(true); setText(String(value)); }}
                    onChange={(e) => {
                        const s = e.target.value;
                        setText(s);
                        const n = accept(s);
                        if (n !== null && n !== value) onChange({ target: { value: String(n) } });
                    }}
                    onBlur={() => { setFocused(false); setText(String(value)); }} />
            );
        };

        // Custom Input Component for standardizing layout
        const InputRow = ({ label, value, onChange, unit, warning, bgClass = "", min, minExclusive }) => (
            <div className={`flex flex-col sm:flex-row sm:items-center justify-between py-2 px-3 rounded-md transition-colors border border-transparent hover:border-slate-200 hover:bg-slate-50 print:flex-row print:items-center print:py-1 print:px-1 ${bgClass}`}>
                <span className="text-slate-700 text-sm mb-1 sm:mb-0 mr-2 flex-1 leading-tight">{label}</span>
                <div className="flex items-center flex-shrink-0 self-start sm:self-auto">
                    {warning && <span className="text-rose-500 text-xs mr-2 whitespace-nowrap no-print">{warning}</span>}
                    <NumInput min={min} minExclusive={minExclusive}
                        className="w-20 sm:w-24 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-sm bg-white shadow-sm print:shadow-none print:p-1"
                        value={value} onChange={onChange} />
                    <span className="text-slate-500 ml-2 text-sm whitespace-nowrap min-w-[2.5rem] text-left">{unit}</span>
                </div>
            </div>
        );

        /* ═══ component ย่อยระดับ module ═══
           ต้องอยู่นอก App เสมอ ถ้านิยามไว้ใน App React จะมองเป็น component ใหม่ทุกครั้งที่ render
           ทำให้ช่องกรอกถูกสร้างใหม่และหลุดโฟกัสหลังพิมพ์ตัวเดียว */
        /* ช่องกรอกขนาดเล็กสำหรับโมดูลแรงด้านข้าง */
        const LatField = ({ label, value, onChange, unit, opts, min, minExclusive }) => (
            <div className="flex flex-col">
                <span className="text-[11px] text-slate-500 leading-tight mb-1">{label}</span>
                {opts ? (
                    <select className="w-full text-xs p-1.5 border border-slate-300 rounded bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                        value={value} onChange={onChange}>
                        {opts.map(o => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
                    </select>
                ) : (
                    <div className="flex items-center">
                        <NumInput min={min} minExclusive={minExclusive}
                            className="w-full p-1.5 border border-slate-300 rounded text-right text-xs bg-white focus:outline-none focus:ring-1 focus:ring-cyan-500 print:shadow-none"
                            value={value} onChange={onChange} />
                        {unit && <span className="text-slate-500 ml-1 text-[10px] whitespace-nowrap">{unit}</span>}
                    </div>
                )}
            </div>
        );

        /* การ์ดตัวเลขสรุปในหน้า Dashboard */
        const StatCard = ({ label, value, unit, cond, tTrue, tFalse, note, muted }) => (
            <div className={`print:p-4 rounded-xl border shadow-sm flex flex-col items-center justify-center text-center ${muted ? 'bg-slate-50 border-slate-200 p-3 sm:p-4' : 'bg-white border-slate-200 p-3 sm:p-6'}`}>
                <span className={`font-medium mb-2 sm:mb-3 ${muted ? 'text-slate-400 text-xs' : 'text-slate-500 text-xs sm:text-sm'}`}>{label}</span>
                <div className={`font-bold mb-2 sm:mb-3 ${muted ? 'text-xl sm:text-2xl text-slate-600' : 'text-2xl sm:text-4xl text-slate-800 print:text-3xl sm:mb-4'}`}>
                    {value}{unit && <span className="text-xs sm:text-sm text-slate-500 ml-1 font-normal">{unit}</span>}
                </div>
                {/* การ์ดอ้างอิงไม่ใช่ผลตัดสิน จึงใช้ป้ายสีเทา ไม่ใช้สีผ่าน/ไม่ผ่าน */}
                {cond !== null && cond !== undefined && muted
                    ? <span className="text-xs text-slate-500 bg-slate-200 px-2 py-1 rounded">{cond ? tTrue : tFalse}</span>
                    : cond !== null && cond !== undefined
                    ? <Badge condition={cond} textTrue={tTrue} textFalse={tFalse} />
                    : <span className="text-xs text-slate-500 bg-slate-100 px-2 py-1 rounded">{tTrue}</span>}
                {note && <span className="text-[10px] text-slate-400 mt-2 leading-tight">{note}</span>}
            </div>
        );

        /* ═══ แสดงวิธีคำนวณตามลำดับ: ประกาศตัวแปร -> สมการ -> แทนค่า -> ผลลัพธ์ ═══ */
        const CalcLine = ({ label, eq, sub, result, unit, refId, note }) => (
            <div className="border-b border-slate-100 py-2 last:border-0">
                <div className="flex flex-col sm:flex-row sm:items-baseline gap-x-3">
                    <div className="text-slate-700 font-semibold text-sm min-w-[10rem] shrink-0">
                        {label}{refId && <Ref id={refId} />}
                    </div>
                    <div className="flex-1 min-w-0">
                        {eq && <div className="font-mono text-xs text-slate-600 break-words">{eq}</div>}
                        {sub && <div className="font-mono text-xs text-slate-500 break-words">= {sub}</div>}
                    </div>
                    <div className="font-bold text-slate-800 text-sm whitespace-nowrap sm:text-right">
                        = {result}{unit && <span className="font-normal text-slate-500 text-xs ml-1">{unit}</span>}
                    </div>
                </div>
                {note && <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{note}</div>}
            </div>
        );

        /* บล็อกย่อยของวิธีคำนวณ */
        const CalcBlock = ({ title, children, tone }) => (
            <div className={`rounded-lg border p-3 mb-3 ${tone === 'result' ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200'} print:bg-transparent`}>
                <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mb-1">{title}</div>
                {children}
            </div>
        );

        const num = (v, d) => (Number.isFinite(v)
            ? v.toLocaleString(undefined, { minimumFractionDigits: d === undefined ? 0 : d, maximumFractionDigits: d === undefined ? 0 : d })
            : '-');

        /* ป้ายอ้างอิงที่มาของสมการ วางท้ายสูตร ชี้เมาส์เพื่อดูรายละเอียด
           รหัส R = ทฤษฎี/มาตรฐานที่ตีพิมพ์  รหัส J = ดุลพินิจของผู้พัฒนา */
        const Ref = ({ id }) => {
            const r = REFS[id];
            if (!r) return null;
            return (
                <span className={`inline-block align-middle ml-1 px-1 rounded text-[9px] font-bold leading-none cursor-help whitespace-nowrap ${id.charAt(0) === 'J' ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-slate-200 text-slate-600 border border-slate-300'}`}
                    style={{ paddingTop: '1px', paddingBottom: '1px', position: 'relative', top: '-1px' }}
                    title={r[0] + ' \u2014 ' + r[1] + (r[2] ? '\n' + r[2] : '')}>{id}</span>
            );
        };

        /* บล็อกอภิธานศัพท์: รับอาร์เรย์ [สัญลักษณ์, คำอธิบาย] */
        const GlossBlock = ({ title, note, items, wide }) => (
            <div className={wide ? 'md:col-span-2 print:col-span-2' : ''}>
                <h4 className="font-semibold text-slate-700 mb-1 mt-4 border-b border-slate-200 pb-1">{title}</h4>
                {note && <p className="text-xs text-slate-500 mb-2 leading-snug">{note}</p>}
                <ul className={`list-disc pl-5 space-y-1 text-slate-600 ${wide ? 'grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-x-6' : ''}`}>
                    {items.map((it, i) => (
                        <li key={i}><strong className="text-slate-800">{it[0]}</strong> &mdash; {it[1]}</li>
                    ))}
                </ul>
            </div>
        );

        const App = () => {
            const [activeTab, setActiveTab] = useState('inputs');
            const TABS = [
                { id: 'inputs', label: 'พารามิเตอร์' },
                { id: 'summary', label: 'สรุปผลและแปลน' },
                { id: 'driving', label: 'แรงผลัก' },
                { id: 'calculations', label: 'รายการคำนวณ' },
                { id: 'resisting', label: 'แรงต้าน' },
                { id: 'stability', label: 'ตรวจสอบเสถียรภาพ' },
                { id: 'bearing', label: 'แรงอัดดินเดิม' },
                { id: 'piles', label: 'แรงเสาเข็ม' },
                { id: 'manual', label: 'คู่มือ' }
            ];

            // Global Inputs State
            const [soil, setSoil] = useState(pick('soil'));
            const [base, setBase] = useState(pick('base'));
            const [surcharge, setSurcharge] = useState(pick('surcharge'));
            const [designLength, setDesignLength] = useState(pick('designLength'));

            // [C4] สัมประสิทธิ์แรงดันดิน: 'auto' | 'ka' (Active) | 'k0' (At-rest)
            const [pressureMode, setPressureMode] = useState(pick('pressureMode'));
            // [C1] แรงดันน้ำยกใต้ฐานราก
            const [useUplift, setUseUplift]   = useState(pick('useUplift'));
            const [upliftMode, setUpliftMode] = useState(pick('upliftMode'));   // 'full' = ไม่ระบายน้ำ | 'seepage' = ระบายที่ Toe
            // เกณฑ์ F.S. ที่ผู้ใช้กำหนดเองได้
            const [fsOtReq, setFsOtReq]       = useState(pick('fsOtReq'));
            const [fsSlideReq, setFsSlideReq] = useState(pick('fsSlideReq'));
            // หน่วยน้ำหนักคอนกรีต (เดิม hardcode 2400 อยู่ 4 จุด)
            const [gamma_conc, setGammaConc]  = useState(pick('gamma_conc'));
            const [safety, setSafety]         = useState(pick('safety'));
            const [project, setProject]       = useState(pick('project'));
            
            // Geometry State
            const [geom, setGeom] = useState(pick('geom'));
            // มีน้ำอยู่เหนือระดับก้นฐานรากหรือไม่ (ใช้เลือกค่า n_h แบบจมน้ำของดินทราย)
            const calcWaterAtBase = geom.waterDepth < (geom.H + geom.T1);

            // Pile Foundation State
            const [pile, setPile] = useState(function () {
                var p = pick('pile');
                /* ข้อมูลเก่าที่บันทึกโหมด 'excess' ไว้ ให้ย้ายมาเป็น 'full' ซึ่งปลอดภัยกว่า */
                if (p.designMode !== 'full' && p.designMode !== 'raft') p.designMode = 'full';
                return p;
            });
            const [raft, setRaft] = useState(pick('raft'));
            const [pileRows, setPileRows] = useState(pick('pileRows'));

            const [pileType, setPileType] = useState(pick('pileType'));
            const pileProfiles = {
                'sq22':   { name: 'สี่เหลี่ยมตัน 0.22x0.22 ม.', comp: 25000, ten: 7500,  shear: 1500, D: 0.22, di: 0, shape: 'square' },
                'sq26':   { name: 'สี่เหลี่ยมตัน 0.26x0.26 ม.', comp: 35000, ten: 10500, shear: 2500, D: 0.26, di: 0, shape: 'square' },
                'sq30':   { name: 'สี่เหลี่ยมตัน 0.30x0.30 ม.', comp: 50000, ten: 15000, shear: 3500, D: 0.30, di: 0, shape: 'square' },
                'sq40':   { name: 'สี่เหลี่ยมตัน 0.40x0.40 ม.', comp: 100000, ten: 30000, shear: 4000, D: 0.40, di: 0, shape: 'square' },
                'spun30': { name: 'กลมกลวง (Spun) D0.30 ม.',    comp: 45000, ten: 13500, shear: 3000, D: 0.30, di: 0.18, shape: 'circle' },
                'custom': { name: 'กำหนดค่าเอง (Custom)' }
            };

            /* ═══ พารามิเตอร์วิเคราะห์แรงด้านข้าง (Broms + เกณฑ์ระยะโก่ง) ═══ */
            const [lat, setLat] = useState(pick('lat'));

            /* ═══ บันทึก / โหลด / ส่งออก พารามิเตอร์ ═══ */
            const [autoSave, setAutoSave] = useState(true);
            const [savedAt, setSavedAt]   = useState(SAVED ? SAVED.t : 0);
            const [storeMsg, setStoreMsg] = useState('');
            const [showRestored, setShowRestored] = useState(!!SAVED);

            const snapshot = () => ({
                soil: soil, base: base, surcharge: surcharge, designLength: designLength,
                geom: geom, pressureMode: pressureMode, useUplift: useUplift, upliftMode: upliftMode,
                fsOtReq: fsOtReq, fsSlideReq: fsSlideReq, gamma_conc: gamma_conc, safety: safety, project: project,
                pile: pile, pileRows: pileRows, pileType: pileType, lat: lat, raft: raft
            });

            const applyData = (d) => {
                const g = (k) => sanitizeField(k, d ? d[k] : undefined);
                setSoil(g('soil')); setBase(g('base')); setSurcharge(g('surcharge'));
                setDesignLength(g('designLength')); setGeom(g('geom'));
                setPressureMode(g('pressureMode')); setUseUplift(g('useUplift')); setUpliftMode(g('upliftMode'));
                setFsOtReq(g('fsOtReq')); setFsSlideReq(g('fsSlideReq')); setGammaConc(g('gamma_conc')); setSafety(g('safety')); setProject(g('project'));
                var np = g('pile');
                if (np.designMode !== 'full' && np.designMode !== 'raft') np.designMode = 'full';
                setPile(np); setPileRows(g('pileRows')); setPileType(g('pileType'));
                setLat(g('lat')); setRaft(g('raft'));
            };

            /* บันทึกอัตโนมัติแบบหน่วงเวลา กันไม่ให้เขียนทุกครั้งที่กดแป้น */
            useEffect(() => {
                if (!autoSave || !store.available) return;
                const t = setTimeout(() => {
                    const now = Date.now();
                    if (store.write({ v: SCHEMA, t: now, d: snapshot() })) setSavedAt(now);
                }, 700);
                return () => clearTimeout(t);
            }, [soil, base, surcharge, designLength, geom, pressureMode, useUplift, upliftMode,
                fsOtReq, fsSlideReq, gamma_conc, safety, project, pile, pileRows, pileType, lat, raft, autoSave]);

            const flash = (m) => { setStoreMsg(m); setTimeout(() => setStoreMsg(''), 3000); };

            const exportJSON = () => {
                try {
                    const txt = JSON.stringify({ v: SCHEMA, t: Date.now(), app: APP_VERSION, d: snapshot() }, null, 2);
                    const blob = new Blob([txt], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    const dt = new Date();
                    a.href = url;
                    a.download = 'retaining-wall-' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2)
                                 + ('0' + dt.getDate()).slice(-2) + '.json';
                    document.body.appendChild(a); a.click(); document.body.removeChild(a);
                    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
                    flash('ส่งออกไฟล์แล้ว');
                } catch (e) { flash('ส่งออกไม่สำเร็จ: ' + e.message); }
            };

            const importJSON = (ev) => {
                const f = ev.target.files && ev.target.files[0];
                ev.target.value = '';
                if (!f) return;
                const rd = new FileReader();
                rd.onload = () => {
                    try {
                        const o = JSON.parse(rd.result);
                        const d = (o && o.d && typeof o.d === 'object') ? o.d : o;
                        if (!d || typeof d !== 'object') throw new Error('โครงสร้างไฟล์ไม่ถูกต้อง');
                        applyData(d);
                        setShowRestored(false);
                        flash('นำเข้าพารามิเตอร์จาก ' + f.name + ' แล้ว');
                    } catch (e) { flash('อ่านไฟล์ไม่สำเร็จ: ' + e.message); }
                };
                rd.onerror = () => flash('อ่านไฟล์ไม่สำเร็จ');
                rd.readAsText(f);
            };

            const [busyWord, setBusyWord] = useState(false);

            const exportWord = () => {
                var src = document.getElementById('report-root');
                if (!src) { flash('ไม่พบเนื้อหารายงาน'); return; }
                setBusyWord(true);
                try {
                    var clone = src.cloneNode(true);

                    /* cloneNode ไม่คัดลอกค่าที่ React ตั้งไว้ในระดับ property จึงต้องคัดมาเอง */
                    var si = src.querySelectorAll('input'), ci = clone.querySelectorAll('input');
                    for (var i = 0; i < si.length && i < ci.length; i++) {
                        ci[i].setAttribute('data-val', si[i].value);
                        ci[i].setAttribute('data-chk', si[i].checked ? '1' : '0');
                    }
                    var ss = src.querySelectorAll('select'), cs = clone.querySelectorAll('select');
                    for (var j = 0; j < ss.length && j < cs.length; j++) {
                        var op = ss[j].options[ss[j].selectedIndex];
                        cs[j].setAttribute('data-val', op ? op.text : '');
                    }

                    /* ตัดสิ่งที่ไม่ต้องอยู่ในรายงานออก */
                    Array.prototype.slice.call(clone.querySelectorAll('*')).forEach(function (el) {
                        if (!el.parentNode) return;
                        var c = el.getAttribute('class') || '';
                        if (/(^|\s)no-print(\s|$)/.test(c) || c.indexOf('print:hidden') !== -1) el.parentNode.removeChild(el);
                    });
                    Array.prototype.slice.call(clone.querySelectorAll('button')).forEach(function (el) {
                        if (el.parentNode) el.parentNode.removeChild(el);
                    });

                    /* ช่องกรอกกลายเป็นข้อความ */
                    Array.prototype.slice.call(clone.querySelectorAll('input,select,textarea')).forEach(function (el) {
                        if (!el.parentNode) return;
                        var t = el.tagName.toLowerCase(), txt;
                        if (t === 'select') txt = el.getAttribute('data-val') || '';
                        else if (el.type === 'checkbox' || el.type === 'radio') txt = el.getAttribute('data-chk') === '1' ? '\u2611' : '\u2610';
                        else txt = el.getAttribute('data-val') || '';
                        var sp = document.createElement('span');
                        sp.textContent = txt;
                        sp.setAttribute('style', 'font-weight:bold;border-bottom:0.75pt solid #64748b;padding:0 4pt;');
                        el.parentNode.replaceChild(sp, el);
                    });

                    /* SVG -> PNG  (ไอคอนเล็กกว่า 200px ตัดทิ้ง ไม่งั้นจะได้รูปจิ๋วเต็มไฟล์) */
                    var jobs = Array.prototype.slice.call(clone.querySelectorAll('svg')).map(function (svg) {
                        var vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
                        var w = vb[2] || 0, h = vb[3] || 0;
                        if (!(w >= 200) || !(h > 0)) {
                            if (svg.parentNode) svg.parentNode.removeChild(svg);
                            return Promise.resolve();
                        }
                        return svgToPng(svg, w, h).then(function (png) {
                            if (!svg.parentNode) return;
                            if (!png) { svg.parentNode.removeChild(svg); return; }
                            var im = document.createElement('img');
                            im.setAttribute('src', png);
                            im.setAttribute('style', 'width:' + Math.min(16.5, w / 40).toFixed(1) + 'cm;height:auto;');
                            svg.parentNode.replaceChild(im, svg);
                        });
                    });

                    Promise.all(jobs).then(function () {
                        wordStyle(clone);
                        var head = '<html xmlns:o="urn:schemas-microsoft-com:office:office"'
                            + ' xmlns:w="urn:schemas-microsoft-com:office:word"'
                            + ' xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8">'
                            + '<title>Retaining Wall Calculation Report</title>'
                            + '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View>'
                            + '<w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->'
                            + '<style>' + WORD_CSS + '</style></head><body>';
                        var html = head + '<div class="WordSection1">' + clone.innerHTML + '</div></body></html>';
                        var blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
                        var url = URL.createObjectURL(blob);
                        var a = document.createElement('a');
                        var dt = new Date();
                        a.href = url;
                        a.download = 'retaining-wall-report-' + dt.getFullYear()
                            + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2) + '.doc';
                        document.body.appendChild(a); a.click(); document.body.removeChild(a);
                        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
                        setBusyWord(false);
                        flash('สร้างไฟล์ Word แล้ว (' + Math.round(html.length / 1024) + ' KB)');
                    })['catch'](function (e) {
                        setBusyWord(false);
                        flash('สร้างไฟล์ไม่สำเร็จ: ' + e.message);
                    });
                } catch (e) {
                    setBusyWord(false);
                    flash('สร้างไฟล์ไม่สำเร็จ: ' + e.message);
                }
            };

            const resetAll = () => {
                if (!window.confirm('ล้างค่าที่บันทึกไว้ แล้วกลับไปใช้ค่าเริ่มต้นทั้งหมด?\n(ควรกด "ส่งออก" เก็บไว้ก่อนถ้ายังต้องใช้)')) return;
                store.clear();
                applyData(DEFAULTS);
                setSavedAt(0); setShowRestored(false);
                flash('กลับไปใช้ค่าเริ่มต้นแล้ว');
            };

            // Layer Visibility State 
            const [showP1, setShowP1] = useState(true);
            const [showP2Tri, setShowP2Tri] = useState(true);
            const [showP2Rect, setShowP2Rect] = useState(true);
            const [showP3, setShowP3] = useState(true);
            const [showP4, setShowP4] = useState(true);

            /* ═══════════════════════════════════════════════════════════════════
               โมดูลตรวจแรงด้านข้างของเสาเข็ม
               หน่วยภายใน: kN, m  แล้วแปลงเป็น kgf ตอนแสดงผล
               ตรวจ 3 กลไก แล้วใช้ค่าที่ต่ำสุด:
                 (1) เกณฑ์ระยะโก่งหัวเข็ม  - คานบนฐานยืดหยุ่น (Hetenyi / Reese-Matlock)
                 (2) หน้าตัดเริ่มแตกร้าว    - M_cr จากคุณสมบัติหน้าตัด
                 (3) กำลังประลัยของดิน      - Broms หาร F.S.
               ═══════════════════════════════════════════════════════════════════ */
            const lateral = useMemo(() => {
                const KGF = 0.00980665;                 // kN ต่อ 1 kgf
                const toKg = (kN) => kN / KGF;
                const D = Math.max(0.01, lat.D);
                const di = Math.max(0, Math.min(lat.di, D * 0.95));

                /* คุณสมบัติหน้าตัด */
                const I = lat.shape === 'circle'
                    ? Math.PI * (Math.pow(D, 4) - Math.pow(di, 4)) / 64
                    : Math.pow(D, 4) / 12;
                const Zs = lat.shape === 'circle' ? (2 * I / D) : Math.pow(D, 3) / 6;

                const fc_MPa  = Math.max(1, lat.fcPile) * 0.0980665;
                const fpe_MPa = Math.max(0, lat.fpe) * 0.0980665;
                const Ec_MPa  = 4700 * Math.sqrt(fc_MPa);
                const EI      = Math.max(1e-6, lat.eiFactor) * Ec_MPa * 1000 * I;   // kN.m2
                const fr_MPa  = 0.62 * Math.sqrt(fc_MPa);
                const Mcr     = (fr_MPa + fpe_MPa) * 1000 * Zs;                     // kN.m
                const My      = Math.max(lat.muFactor, 1.0) * Mcr;                  // kN.m
                const isFixed = lat.fixity === 'fixed';
                const nHinge  = isFixed ? 2 : 1;

                let k = 0, beta = 0, T = 0, charLen = 0, quad = null;
                let y_per_H = 0, M_per_H = 0, H_ult = 0, longOK = true, longCrit = '';
                const cu_kPa = Math.max(0.1, lat.cu) * 9.80665;                     // ตัน/ม.2 -> kPa

                if (lat.soilType === 'clay') {
                    /* ดินเหนียว: โมดูลัสคงที่ตามความลึก  k = 67 c_u (Davisson) */
                    k = 67 * cu_kPa;                                                // kN/m2
                    beta = Math.pow(k / (4 * EI), 0.25);                            // 1/m
                    charLen = 1 / beta;
                    y_per_H = isFixed ? (beta / k) : (2 * beta / k);                // m ต่อ kN
                    M_per_H = isFixed ? (1 / (2 * beta)) : (0.322 / beta);          // kN.m ต่อ kN
                    /* Broms ดินเหนียว: p_u = 9 c_u D ที่ z > 1.5D
                       n*M_y = H(1.5D + 0.5f) , f = H/(9 c_u D)  ->  aH^2 + bH - n*M_y = 0 */
                    const a = 1 / (18 * cu_kPa * D), b = 1.5 * D;
                    H_ult = (-b + Math.sqrt(b * b + 4 * a * nHinge * My)) / (2 * a);
                    quad = { a: a, b: b, c: nHinge * My };
                    longOK = beta * lat.Lpile >= 2.5;
                    longCrit = '\u03B2L = ' + (beta * lat.Lpile).toFixed(2) + ' (ต้อง \u2265 2.5)';
                } else {
                    /* ดินทราย: โมดูลัสเพิ่มตามความลึก  k = n_h z  (Reese-Matlock) */
                    const submerged = calcWaterAtBase;
                    const NH = { loose: [2200, 1300], medium: [6600, 4400], dense: [17600, 10900] };
                    const nh = (NH[lat.sandDensity] || NH.medium)[submerged ? 1 : 0];  // kN/m3
                    T = Math.pow(EI / nh, 0.2);
                    charLen = T;
                    y_per_H = (isFixed ? 0.93 : 2.43) * Math.pow(T, 3) / EI;
                    M_per_H = (isFixed ? 0.93 : 0.77) * T;
                    /* Broms ดินทราย: p_u = 3 K_p gamma' D z
                       n*M_y = 0.5467 H^1.5 / sqrt(K_p gamma' D) */
                    const Kp = Math.pow(Math.tan((45 + lat.phiLat / 2) * Math.PI / 180), 2);
                    const g_eff = (submerged ? 1100 : 1800) * 0.00980665;              // kN/m3
                    const denom = Math.sqrt(Math.max(1e-9, Kp * g_eff * D));
                    H_ult = Math.pow(nHinge * My * denom / 0.5467, 2 / 3);
                    quad = { Kp: Kp, g_eff: g_eff, denom: denom, nh: nh };
                    longOK = lat.Lpile / T >= 4;
                    longCrit = 'L/T = ' + (lat.Lpile / T).toFixed(2) + ' (ต้อง \u2265 4)';
                }

                const H_defl  = y_per_H > 0 ? (Math.max(0, lat.yLimit) / 1000) / y_per_H : 0;
                /* [ข.3] ก่อนแตกร้าว หน้าตัดยังเต็ม จึงต้องหาโมเมนต์ที่หัวเข็มด้วย EI หน้าตัดเต็ม
                   EI ที่สูงกว่าทำให้ beta ต่ำลง (หรือ T ยาวขึ้น) และโมเมนต์ต่อแรง H สูงขึ้น
                   รุ่นก่อนใช้ EI แตกร้าว ทำให้ H_crack สูงเกินจริง */
                const EI_g = Ec_MPa * 1000 * I;
                const crackGross = lat.crackEI !== 'cracked';
                const EI_crack = crackGross ? EI_g : EI;
                let M_per_H_crack = M_per_H, beta_crack = beta, T_crack = T;
                if (crackGross) {
                    if (lat.soilType === 'clay') {
                        beta_crack = Math.pow(k / (4 * EI_g), 0.25);
                        M_per_H_crack = isFixed ? (1 / (2 * beta_crack)) : (0.322 / beta_crack);
                    } else {
                        T_crack = Math.pow(EI_g / ((quad && quad.nh) || 1), 0.2);
                        M_per_H_crack = (isFixed ? 0.93 : 0.77) * T_crack;
                    }
                }
                const H_crack = M_per_H_crack > 0 ? Mcr / M_per_H_crack : 0;
                const H_broms = H_ult / Math.max(0.1, lat.fsBroms);

                const modes = [
                    { key: 'defl',  label: 'เกณฑ์ระยะโก่ง ' + lat.yLimit + ' มม.', H: H_defl },
                    { key: 'crack', label: 'หน้าตัดเริ่มแตกร้าว (M_cr)',            H: H_crack },
                    { key: 'broms', label: 'Broms ประลัย / F.S. ' + lat.fsBroms,   H: H_broms }
                ];
                let gov = modes[0];
                modes.forEach(m => { if (m.H < gov.H) gov = m; });

                const pMult = Math.max(0.1, Math.min(1, lat.pMult));
                const H_allow = gov.H * pMult;
                const M_at_allow = H_allow / pMult * M_per_H;

                return {
                    I, Zs, Ec_MPa, EI, Mcr, My, isFixed, nHinge,
                    k, beta, T, charLen, y_per_H, M_per_H,
                    EI_g, EI_crack, crackGross, M_per_H_crack, beta_crack, T_crack,
                    H_defl, H_crack, H_ult, H_broms, modes, gov, quad, D, di,
                    pMult, H_allow, M_at_allow, longOK, longCrit, cu_kPa,
                    H_allow_kg: toKg(H_allow), Mcr_tm: Mcr / 9.80665, My_tm: My / 9.80665,
                    toKg
                };
            }, [lat, calcWaterAtBase]);

            const calc = useMemo(() => {
                const gamma_w = 1000;
                const gamma_sub = soil.gamma_sat - gamma_w;

                /* ── [C4] สัมประสิทธิ์แรงดันดิน ─────────────────────────────────────
                   กำแพงที่ยืนบนเสาเข็มขยับ/หมุนไม่ได้ถึง 0.001-0.004H จึงไม่เกิดสภาวะ
                   Active ต้องใช้ K0 = 1 - sin(phi)  (ที่ phi=30 องศา สูงกว่า Ka ราว 50%) */
                const K_active = Math.pow(Math.tan((45 - soil.phi_backfill / 2) * Math.PI / 180), 2);
                const K_rest   = Math.max(0, 1 - Math.sin(soil.phi_backfill * Math.PI / 180));
                const K_mode   = pressureMode === 'auto' ? (pile.usePiles ? 'k0' : 'ka') : pressureMode;
                const Ka       = K_mode === 'k0' ? K_rest : K_active;

                /* [ข.1] แรงเสียดทานก้นฐาน f = tan(delta), delta = deltaRatio x phi_base
                   ค่าเริ่มต้น 2/3 (Das, Bowles) รุ่นก่อนใช้ delta = phi_base ซึ่งไม่อยู่ฝั่งปลอดภัย */
                const deltaRatio = (safety.deltaRatio > 0 && safety.deltaRatio <= 1) ? safety.deltaRatio : 1;
                const delta_deg = deltaRatio * soil.phi_base;
                const f_calc = Math.tan(delta_deg * Math.PI / 180);
                const c_adh = Math.max(0, safety.adhesion);
                const L = designLength > 0 ? designLength : 1;

                const B = geom.C + geom.D + geom.F;
                const m = Math.max(0, geom.D - geom.G);
                const H_tot = geom.H + geom.T1;

                /* ── ระดับน้ำ ─────────────────────────────────────────────────────
                   h_w   = ความสูงน้ำเหนือระดับก้นฐานราก (ใช้กับแรงดันด้านข้าง+uplift)
                   h_dry = ความหนาชั้นดินแห้งทั้งหมด (กินเข้าช่วง T1 ได้ถ้าน้ำอยู่ลึก)
                   [M2] เดิมบังคับให้มีน้ำสูง T1 เสมอ ทำให้ปิดน้ำไม่ได้ */
                const d_w   = Math.max(0, Math.min(geom.waterDepth, H_tot));
                const h_w   = Math.max(0, H_tot - d_w);
                const h_dry = Math.max(0, H_tot - h_w);

                /* d2/d3 = ส่วนแห้ง/ส่วนจมน้ำ เฉพาะช่วงความสูงตัวกำแพง H (ใช้คิดน้ำหนักดิน) */
                const d2 = Math.max(0, Math.min(d_w, geom.H));
                const d3 = Math.max(0, geom.H - d2);

                /* ── แรงผลักด้านข้าง ────────────────────────────────────────────── */
                const p1 = Ka * surcharge;
                const P1 = p1 * H_tot * L;
                const y1 = H_tot / 2;

                const p2 = Ka * soil.gamma_c * h_dry;
                const P2_tri  = 0.5 * p2 * h_dry * L;
                const y2_tri  = h_w + (h_dry / 3);
                const P2_rect = p2 * h_w * L;
                const y2_rect = h_w / 2;
                const P2 = P2_tri + P2_rect;

                const p3 = Ka * gamma_sub * h_w;
                const P3 = 0.5 * p3 * h_w * L;
                const y3 = h_w / 3;

                const p4 = gamma_w * h_w;
                const P4 = 0.5 * p4 * h_w * L;
                const y4 = h_w / 3;

                const sumP = P1 + P2 + P3 + P4;
                const MO = (P1*y1) + (P2_tri*y2_tri) + (P2_rect*y2_rect) + (P3*y3) + (P4*y4);

                /* ── น้ำหนักแนวดิ่ง (โมเมนต์รอบ Toe ที่ x = 0) ──────────────────── */
                const w1 = geom.C * geom.T1 * gamma_conc * L;
                const x1 = geom.C / 2;

                const w2 = geom.G * geom.H * gamma_conc * L;
                const x2 = geom.C + (geom.G / 2);

                const w3 = 0.5 * m * geom.H * gamma_conc * L;
                const x3 = geom.C + geom.G + (m / 3);

                const w4 = (geom.D + geom.F) * geom.T1 * gamma_conc * L;
                const x4 = geom.C + ((geom.D + geom.F) / 2);

                const Area_tot = 0.5 * m * geom.H;
                const m2 = geom.H > 0 ? m * (d3 / geom.H) : 0;
                const Area_wet = 0.5 * m2 * d3;
                const Area_dry = Area_tot - Area_wet;
                const W5_wet = Area_wet * soil.gamma_sat * L;
                const W5_dry = Area_dry * soil.gamma_c * L;
                const w5 = W5_wet + W5_dry;

                const x_tot = geom.C + geom.D - (m / 3);
                const x_wet = geom.C + geom.D - (m2 / 3);
                const x_dry = Area_dry > 0 ? ((Area_tot * x_tot) - (Area_wet * x_wet)) / Area_dry : 0;
                const x5 = w5 > 0 ? ((W5_dry * x_dry) + (W5_wet * x_wet)) / w5 : 0;

                const w6 = geom.F * d2 * soil.gamma_c * L;
                const x6 = geom.C + geom.D + (geom.F / 2);

                const w7 = geom.F * d3 * soil.gamma_sat * L;
                const x7 = geom.C + geom.D + (geom.F / 2);

                const w8 = surcharge * (m + geom.F) * L;
                const x8 = geom.C + geom.G + ((m + geom.F) / 2);

                /* น้ำหนักถาวร (ไม่รวม surcharge จร) และน้ำหนักรวม */
                const sumV_perm = w1 + w2 + w3 + w4 + w5 + w6 + w7;
                const MR_perm   = (w1*x1)+(w2*x2)+(w3*x3)+(w4*x4)+(w5*x5)+(w6*x6)+(w7*x7);
                const sumV = sumV_perm + w8;
                const MR   = MR_perm + (w8 * x8);

                /* ── [C1] แรงดันน้ำยกใต้ฐานราก (Uplift / Buoyancy) ────────────────
                   เดิมใช้ gamma_sat คิดน้ำหนักดินจมน้ำ (total weight) แต่ไม่ใส่ uplift
                   = นับน้ำหนักน้ำเป็นแรงต้าน แล้วยังคิดแรงดันน้ำด้านข้าง (P4) ซ้ำอีก
                   'full'    : แรงดันสม่ำเสมอเต็มค่า = ไม่มีระบบระบายน้ำ (conservative)
                   'seepage' : ลดเป็นสามเหลี่ยม 0 ที่ Toe = มีชั้นระบายน้ำ/weep hole ที่ Toe */
                const u_heel = gamma_w * h_w;
                const u_toe  = upliftMode === 'seepage' ? 0 : u_heel;
                const U   = useUplift ? 0.5 * (u_toe + u_heel) * B * L : 0;
                const x_U = (u_toe + u_heel) > 0
                            ? (B / 3) * (u_toe + 2 * u_heel) / (u_toe + u_heel)
                            : B / 2;
                const M_U = U * x_U;

                /* ── [C2][C3] คำนวณแรงแบกทานใต้ฐานอย่างถูกต้อง ───────────────────── */
                const bearingOf = (V, X_bar) => {
                    const e = (B / 2) - X_bar;
                    const absE = Math.abs(e);
                    const inMid = B > 0 && absE <= B / 6;
                    const peakAt = X_bar <= B / 2 ? 'toe' : 'heel';
                    if (!(V > 0) || !(B > 0) || !(L > 0)) {
                        return { e, absE, inMid, peakAt, q_max: 0, q_min: 0, B_eff: 0, mode: 'none', valid: false };
                    }
                    if (X_bar <= 0 || X_bar >= B) {
                        /* แรงลัพธ์ตกนอกฐานราก - ไม่มีการกระจายแรงที่สมดุลได้ */
                        return { e, absE, inMid: false, peakAt, q_max: Infinity, q_min: 0, B_eff: 0, mode: 'outside', valid: false };
                    }
                    if (inMid) {
                        /* [C3] ต้องใช้ |e| ไม่งั้น q_max/q_min สลับกันเมื่อแรงลัพธ์ตกฝั่ง Heel */
                        return { e, absE, inMid, peakAt,
                                 q_max: (V / (B * L)) * (1 + 6 * absE / B),
                                 q_min: (V / (B * L)) * (1 - 6 * absE / B),
                                 B_eff: B, mode: 'trapezoid', valid: true };
                    }
                    /* [C2] หลุด middle-third: ดินรับแรงดึงไม่ได้ ต้องกระจายแบบสามเหลี่ยม
                       a = ระยะจากขอบที่รับแรงสูงสุด ถึงแนวแรงลัพธ์ ; ความยาวสัมผัส = 3a */
                    const a = Math.min(X_bar, B - X_bar);
                    return { e, absE, inMid, peakAt,
                             q_max: (2 * V) / (3 * a * L), q_min: 0,
                             B_eff: 3 * a, mode: 'triangle', valid: true };
                };

                /* ── [C6] สองกรณีบรรทุก ────────────────────────────────────────────
                   LC1: คิด surcharge จร ทั้งด้านผลักและด้านต้าน
                   LC2: คิด surcharge จร เฉพาะด้านผลัก (ตัด W8 ออกจากแรงต้าน)
                   น้ำหนักจรจะหายไปเมื่อไหร่ก็ได้ จึงพึ่งเป็นแรงต้านไม่ได้ */
                const evalCase = (label, withSurchargeV) => {
                    const V  = (withSurchargeV ? sumV : sumV_perm) - U;
                    const Mr = (withSurchargeV ? MR   : MR_perm)   - M_U;
                    const Mr_g = withSurchargeV ? MR : MR_perm;          /* โมเมนต์ต้านก่อนหักแรงยก */
                    const X_bar    = V > 0     ? (Mr - MO) / V       : 0;
                    const b = bearingOf(V, X_bar);
                    /* [ข.2] 'add': M_U เป็นโมเมนต์พลิก  FS = ΣM_R / (ΣM_O + M_U)  (ค่าเริ่มต้น ฝั่งปลอดภัย)
                             'subtract': หัก M_U จากโมเมนต์ต้าน  FS = (ΣM_R - M_U) / ΣM_O  (วิธีของรุ่นก่อน) */
                    const otAdd    = safety.otMethod !== 'subtract';
                    const OT_num   = otAdd ? Mr_g : Mr;
                    const OT_den   = otAdd ? (MO + M_U) : MO;
                    const FS_ot    = OT_den > 0 ? OT_num / OT_den : Infinity;
                    /* [ข.1] แรงยึดเกาะคิดเฉพาะความกว้างที่สัมผัสดิน B_eff */
                    const H_adh    = c_adh * (b.B_eff > 0 ? b.B_eff : 0) * L;
                    const R_slide  = f_calc * V + H_adh;
                    const FS_slide = sumP > 0  ? R_slide / sumP : Infinity;
                    /* [ข.4] ตรวจแรงแบกทานเมื่อแรงลัพธ์เอียงและเยื้องศูนย์ (Meyerhof)
                       theta = atan(ΣP / V) ; i_q = (1 - theta/90)^2 ; i_g = (1 - theta/phi)^2
                       q' = V / (B' L) , B' = B - 2|e|  ต้องไม่เกิน i x q_allow */
                    const theta    = V > 0 ? Math.atan(sumP / V) * 180 / Math.PI : 90;
                    const i_q      = Math.pow(Math.max(0, 1 - theta / 90), 2);
                    const i_g      = soil.phi_base > 0 ? Math.pow(Math.max(0, 1 - theta / soil.phi_base), 2) : i_q;
                    const inclMode = safety.bearingIncl === 'q' || safety.bearingIncl === 'none' ? safety.bearingIncl : 'gamma';
                    const i_b      = inclMode === 'q' ? i_q : inclMode === 'gamma' ? i_g : 1;
                    const B_p      = B - 2 * b.absE;
                    const q_eff    = (b.valid && B_p > 0 && L > 0) ? V / (B_p * L) : Infinity;
                    const q_lim    = i_b * base.q_allow;
                    const inclRatio = q_lim > 0 ? q_eff / q_lim : Infinity;
                    const okIncl   = inclMode === 'none' || (Number.isFinite(q_eff) && q_eff <= q_lim);
                    return Object.assign({ label, withSurchargeV, V, Mr, Mr_g, OT_num, OT_den, FS_ot, H_adh, R_slide, FS_slide, X_bar,
                                           theta, i_q, i_g, inclMode, i_b, B_p, q_eff, q_lim, inclRatio, okIncl }, b);
                };
                const LC1 = evalCase('LC1', true);
                const LC2 = evalCase('LC2', false);
                const cases = [LC1, LC2];

                /* ค่าที่ใช้ตัดสิน = กรณีที่วิกฤตที่สุดของแต่ละหัวข้อ */
                const FS_ot    = Math.min(LC1.FS_ot, LC2.FS_ot);
                const FS_slide = Math.min(LC1.FS_slide, LC2.FS_slide);
                const govOT    = LC1.FS_ot    <= LC2.FS_ot    ? LC1 : LC2;
                const govSL    = LC1.FS_slide <= LC2.FS_slide ? LC1 : LC2;
                const govQ     = LC1.q_max    >= LC2.q_max    ? LC1 : LC2;
                const govIncl  = LC1.inclRatio >= LC2.inclRatio ? LC1 : LC2;
                const inclOn   = govIncl.inclMode !== 'none';

                const X_bar = govQ.X_bar, e = govQ.e, q_max = govQ.q_max, q_min = govQ.q_min;
                const B_eff = govQ.B_eff, bearingMode = govQ.mode, isMiddleThird = govQ.inMid;
                const peakAt = govQ.peakAt, bearingValid = govQ.valid;
                const B6 = B / 6;
                const sumV_net = govQ.V, MR_net = govQ.Mr;

                const okOT    = FS_ot    >= fsOtReq;
                const okSlide = FS_slide >= fsSlideReq;
                const okBearQ = bearingValid && q_max <= base.q_allow;
                const okIncl  = cases.every(c => c.okIncl);
                const okBear  = okBearQ && okIncl;
                const okEcc   = cases.every(c => c.inMid);

                /* ── [C5] แรงในเสาเข็ม ────────────────────────────────────────────── */
                const robustF = (pile.usePiles && pile.designMode === 'raft')
                    ? Math.max(1, raft.robust) : 1;
                const N_piles = pileRows.length;
                const x_cg_pile = N_piles > 0 ? pileRows.reduce((sum, x) => sum + x, 0) / N_piles : 0;
                let sum_d2 = 0;
                pileRows.forEach(x => { const d = x_cg_pile - x; sum_d2 += (d * d); });
                /* ตรวจการจัดวางแถวเสาเข็ม: ต้องมีอย่างน้อย 2 แถวที่ x ต่างกัน และทุกแถวอยู่ในฐาน 0 <= x <= B
                   ถ้าไม่ครบ สูตร P = V/N +- M d / Σd² ใช้ไม่ได้ (Σd² = 0 ทำให้โมเมนต์หายไป) */
                const pileGeomIssues = [];
                if (pile.usePiles) {
                    const xsDistinct = pileRows.filter((x, i) => pileRows.findIndex(y => Math.abs(y - x) < 1e-6) === i);
                    if (N_piles < 2) pileGeomIssues.push('ต้องมีเสาเข็มอย่างน้อย 2 แถว');
                    else if (xsDistinct.length < 2 || !(sum_d2 > 1e-9)) pileGeomIssues.push('แถวเสาเข็มต้องมีตำแหน่ง x ต่างกันอย่างน้อย 2 ค่า');
                    pileRows.forEach((x, i) => {
                        if (x < 0 || x > B) pileGeomIssues.push('แถว ' + (i + 1) + ' (x = ' + x + ' ม.) อยู่นอกฐาน 0 ถึง ' + B.toFixed(2) + ' ม.');
                    });
                }
                const pileGeomOK = pileGeomIssues.length === 0;

                /* ═══ [PR] แบบจำลอง Piled Raft ═══════════════════════════════════
                   เลิกแบ่งแรงด้วย "กำลัง" เปลี่ยนมาแบ่งด้วย "การเคลื่อนตัวที่ต้องเท่ากัน"
                   ฐานรากถือเป็นแผ่นแกร่ง  w(x) = w0 + theta*x  เหลือตัวแปร 2 ตัว
                     SumV = ks*Ly*Int(w dx) + Sum(Kp*w(xi))
                     SumM = ks*Ly*Int(w*x dx) + Sum(Kp*w(xi)*xi)
                   แก้ระบบ 2x2 แล้ววนซ้ำตัดช่วงที่ w < 0 ออก เพราะดินรับแรงดึงไม่ได้
                   ใส่ ks = 0 จะได้ผลเท่าโหมด Full Load พอดี ใช้เป็นกรณีตรวจความทนทาน */
                const ks_raft = (raft.sSoil > 0 && base.q_allow > 0)
                    ? base.q_allow / (raft.sSoil / 1000) : 0;          /* กก./ม.³ */
                const Kp_raft = (raft.sPile > 0 && pile.allowComp > 0)
                    ? pile.allowComp / (raft.sPile / 1000) : 0;        /* กก./ม. ต่อเข็ม 1 ต้น */

                const solveRaft = (Vg, Mg, ks, Kp) => {
                    if (!(Vg > 0) || !(B > 0) || N_piles === 0 || !(Kp > 0)) return null;
                    let SKp = 0, SKx = 0, SKx2 = 0;
                    pileRows.forEach(x => { SKp += Kp; SKx += Kp * x; SKx2 += Kp * x * x; });
                    let a = 0, b = (ks > 0 ? B : 0), w0 = 0, th = 0, conv = false;
                    let steps = null, nIter = 0;
                    for (let it = 0; it < 40; it++) {
                        nIter = it + 1;
                        const c0 = ks * pile.spacingL;
                        const S0 = c0 * (b - a);
                        const S1 = c0 * (b * b - a * a) / 2;
                        const S2 = c0 * (b * b * b - a * a * a) / 3;
                        const A11 = S0 + SKp, A12 = S1 + SKx, A22 = S2 + SKx2;
                        const det = (A11 * A22) - (A12 * A12);
                        if (!(Math.abs(det) > 1e-9)) return null;
                        w0 = ((Vg * A22) - (A12 * Mg)) / det;
                        th = ((A11 * Mg) - (A12 * Vg)) / det;
                        /* เก็บค่ากลางไว้แสดงวิธีคำนวณในรายงาน */
                        steps = { c0, S0, S1, S2, SKp, SKx, SKx2, A11, A12, A22, det, a, b, Vg, Mg };
                        if (!(ks > 0)) { conv = true; break; }
                        let na = a, nb = b;
                        if (th < 0 && (w0 + th * b) < 0) nb = Math.max(a, Math.min(b, -w0 / th));
                        if (th > 0 && (w0 + th * a) < 0) na = Math.min(b, Math.max(a, -w0 / th));
                        if (Math.abs(na - a) < 1e-9 && Math.abs(nb - b) < 1e-9) { conv = true; break; }
                        a = na; b = nb;
                        if (b - a < 1e-6) { a = 0; b = 0; }
                    }
                    const wAt = (x) => w0 + th * x;
                    const c0 = ks * pile.spacingL;
                    const Fs = (b > a) ? c0 * ((w0 * (b - a)) + (th * (b * b - a * a) / 2)) : 0;
                    const rows = pileRows.map((x, i) => ({ id: i + 1, x, w: wAt(x), P: Kp * wAt(x) }));
                    const qA = (b > a) ? ks * wAt(a) : 0;
                    const qB = (b > a) ? ks * wAt(b) : 0;
                    return { w0, th, a, b, conv, steps, nIter, contact: B > 0 ? (b - a) / B : 0,
                             Fs, share: Vg > 0 ? Fs / Vg : 0, rows,
                             q_a: qA, q_b: qB, q_max: Math.max(qA, qB, 0),
                             w_max: Math.max(wAt(0), wAt(B)), wAt };
                };

                const pileCaseOf = (c) => {
                    if (N_piles === 0 || !pile.usePiles) return null;
                    const V_grp = (c.V / L) * pile.spacingL;
                    const P_grp = (sumP / L) * pile.spacingL;
                    /* [C5] โมเมนต์ต้องอ้างอิงจุดเดียวกับสูตรที่ใช้เสมอ */
                    const M_grp = V_grp * (x_cg_pile - c.X_bar);
                    const M_toe = V_grp * c.X_bar;

                    if (pile.designMode === 'raft') {
                        const S = solveRaft(V_grp, M_toe, ks_raft, Kp_raft);  /* ออกแบบ: ดินช่วยรับ */
                        const N = solveRaft(V_grp, M_toe, 0, Kp_raft);        /* ทนทาน: ดินไม่ช่วย */
                        const rows = pileRows.map((x, i) => ({
                            id: i + 1, x, d: x_cg_pile - x,
                            p_axial: S ? S.rows[i].P : 0,
                            n_axial: N ? N.rows[i].P : 0
                        }));
                        /* ═══ [PR-H] แรงราบ: ก้นฐานมีแรงกดจริง จึงมีแรงเสียดทานช่วยรับ ═══
                           แรงตั้งฉากที่ใช้ = F_soil ที่ได้จากการแก้สมการ (หักแรงยกใต้ฐานไปแล้ว)
                           ไม่ใช่ SumV ทั้งก้อน เพราะส่วนที่เหลือถ่ายลงเสาเข็มไม่ได้กดที่ก้นฐาน
                           แรงเสียดทานเป็นค่าประลัย จึงหารด้วย F.S. ลื่นไถลก่อนนำมาใช้
                           ส่วนกำลังด้านข้างของเข็มเป็นค่าใช้งานอยู่แล้ว จึงไม่หารซ้ำ */
                        const Fs_soil = S ? Math.max(0, S.Fs) : 0;
                        const H_fric_ult = f_calc * Fs_soil;
                        const H_fric_use = H_fric_ult / Math.max(1, fsSlideReq);
                        const H_pile_d = Math.max(0, P_grp - H_fric_use);   /* เข็มรับส่วนที่เหลือ */
                        return { label: c.label, mode: 'raft', V_grp, M_grp, P_grp, rows,
                                 Fs_soil, H_fric_ult, H_fric_use,
                                 H_pile_d, H_pile_n: P_grp,
                                 V_shear: H_pile_d / N_piles,      /* กรณีออกแบบ */
                                 V_shear_n: P_grp / N_piles,       /* กรณีทนทาน ดินไม่ช่วย */
                                 X_bar: c.X_bar, soil: S, nosoil: N };
                    }
                    const rows = pileRows.map((x, i) => {
                        const d = x_cg_pile - x;
                        const p = (V_grp / N_piles) + (sum_d2 > 0 ? (M_grp * d / sum_d2) : 0);
                        return { id: i + 1, x, d, p_axial: p, n_axial: p };
                    });
                    /* โหมด Full Load: สมมติว่าดินไม่รับแรงกดเลย จึงไม่มีแรงตั้งฉากที่ก้นฐาน
                       และไม่มีแรงเสียดทานมาช่วย ซึ่งสอดคล้องกันในตัวเอง */
                    return { label: c.label, mode: 'full', V_grp, M_grp, P_grp, rows,
                             Fs_soil: 0, H_fric_ult: 0, H_fric_use: 0,
                             H_pile_d: P_grp, H_pile_n: P_grp,
                             V_shear: P_grp / N_piles, V_shear_n: P_grp / N_piles,
                             X_bar: c.X_bar, soil: null, nosoil: null };
                };
                const pc1 = pileCaseOf(LC1);
                const pc2 = pileCaseOf(LC2);

                /* envelope จากทั้งสองกรณีบรรทุก แยกกรณีออกแบบ (ดินช่วย) กับกรณีทนทาน (ดินไม่ช่วย) */
                const pile_results = (!pc1 || !pc2) ? [] : pileRows.map((x, i) => {
                    const a1 = pc1.rows[i].p_axial, a2 = pc2.rows[i].p_axial;
                    const n1 = pc1.rows[i].n_axial, n2 = pc2.rows[i].n_axial;
                    return { id: i + 1, x, d: x_cg_pile - x,
                             lc1: a1, lc2: a2, n_lc1: n1, n_lc2: n2,
                             p_comp: Math.max(a1, a2, 0), p_ten: Math.min(a1, a2, 0),
                             n_comp: Math.max(n1, n2, 0), n_ten: Math.min(n1, n2, 0),
                             p_axial: Math.abs(a1) >= Math.abs(a2) ? a1 : a2 };
                });
                const V_shear_pile   = (!pc1 || !pc2) ? 0 : Math.max(pc1.V_shear, pc2.V_shear);
                const V_shear_pile_n = (!pc1 || !pc2) ? 0 : Math.max(pc1.V_shear_n, pc2.V_shear_n);
                /* กรณีวิกฤตของแรงเสียดทาน = กรณีที่ดินรับแรงกดน้อยที่สุด */
                const fricGov = (!pc1 || !pc2) ? null : (pc1.H_fric_use <= pc2.H_fric_use ? pc1 : pc2);
                const govPile = (!pc1 || !pc2) ? null : (pc1.V_grp >= pc2.V_grp ? pc1 : pc2);

                /* ═══ [PR] ผลเฉพาะโหมด Piled Raft ═══ */
                const raftMode = pile.usePiles && pile.designMode === 'raft' && N_piles > 0;
                const raftCases = (raftMode && pc1 && pc2 && pc1.soil && pc2.soil) ? [pc1, pc2] : [];
                /* กรณีวิกฤตของ raft = ที่ทรุดตัวมากที่สุด */
                const raftGov = raftCases.length
                    ? (pc1.soil.w_max >= pc2.soil.w_max ? pc1 : pc2) : null;
                const raftS   = raftGov ? raftGov.soil : null;
                const raftN   = raftGov ? raftGov.nosoil : null;
                const okRaftSettle  = !raftMode || !raftS || ((raftS.w_max * 1000) <= raft.sLimit);
                const okRaftQ       = !raftMode || !raftS || (raftS.q_max <= base.q_allow);
                const okRaftContact = !raftMode || !!raft.contactOK;
                const okRaftSolve   = !raftMode || (!!raftS && !!raftN && raftS.conv);

                /* กรณีออกแบบต้อง <= พิกัดใช้งาน  และกรณีทนทาน (ดินไม่ช่วย) ต้อง <= พิกัด x robust */
                /* ถ้าแก้สมการ raft ไม่สำเร็จ (เช่น ความแข็งเป็นศูนย์) ต้องไม่ขึ้นว่าผ่าน */
                const okPileComp  = okRaftSolve && pileGeomOK
                                 && pile_results.every(p => p.p_comp <= pile.allowComp)
                                 && pile_results.every(p => p.n_comp <= pile.allowComp * robustF);
                const okPileTen   = okRaftSolve && pileGeomOK
                                 && pile_results.every(p => Math.abs(p.p_ten) <= pile.allowTen)
                                 && pile_results.every(p => Math.abs(p.n_ten) <= pile.allowTen * robustF);
                /* ═══ กำลังรับแรงเฉือนของเสาเข็ม — แหล่งความจริงเดียว ═══
                   ทุกจุดที่แสดงผลต้องอ้าง shearCap ตัวนี้ ห้ามอ่าน pile.allowShear ตรงๆ
                   มิฉะนั้นป้ายกับเงื่อนไขจะไม่ตรงกัน */
                const shearFromBroms = lat.enabled && lat.useForCheck;
                const shearCap       = shearFromBroms ? lateral.H_allow_kg : pile.allowShear;
                /* กำลัง <= 0 ไม่ใช่ "ผ่าน" แต่แปลว่ายังไม่ได้กำหนดกำลัง จึงต้องไม่ผ่าน */
                const shearCapValid  = shearCap > 0;
                /* กรณีออกแบบต้อง <= พิกัด และกรณีทนทาน (ไม่มีแรงเสียดทาน) ต้อง <= พิกัด x robust
                   หลักการเดียวกับแนวดิ่ง: ให้ดินช่วยเรื่องการใช้งาน แต่ห้ามฝากความปลอดภัยไว้กับมัน */
                const okPileShear    = shearCapValid && pileGeomOK
                                    && V_shear_pile <= shearCap
                                    && V_shear_pile_n <= shearCap * robustF;
                const shearRatio     = shearCapValid ? V_shear_pile / shearCap : Infinity;
                const shearRatioN    = shearCapValid ? V_shear_pile_n / (shearCap * robustF) : Infinity;
                /* กำลังต้านการลื่นไถลของทั้งระบบ (เสียดทานก้นฐาน + กำลังด้านข้างของเข็มทุกต้น) */
                const P_grp_gov      = govPile ? govPile.P_grp : 0;
                const H_fric_sys     = fricGov ? fricGov.H_fric_use : 0;
                const R_slide_sys    = H_fric_sys + (N_piles * (shearCapValid ? shearCap : 0));
                const util_slide_sys = R_slide_sys > 0 ? P_grp_gov / R_slide_sys : Infinity;
                /* กรณีทนทาน: ไม่มีแรงเสียดทาน เข็มต้องรับแรงราบทั้งหมด */
                const R_slide_sys_n  = N_piles * (shearCapValid ? shearCap * robustF : 0);
                const util_slide_n   = R_slide_sys_n > 0 ? P_grp_gov / R_slide_sys_n : Infinity;

                /* ค่าที่คงชื่อเดิมไว้เพื่อความเข้ากันได้กับส่วนแสดงผล */
                const V_pile = govPile ? govPile.V_grp : 0;
                const P_pile = govPile ? govPile.P_grp : 0;
                const M_cg_pile = govPile ? govPile.M_grp : 0;
                const V_design_sp = V_pile, M_design_sp = M_cg_pile, P_design_sp = P_pile;

                return {
                    f_calc, deltaRatio, delta_deg, c_adh, gamma_conc,
                    K_active, K_rest, K_mode, Ka,
                    B, m, gamma_w, gamma_sub, d2, d3, d_w, h_w, h_dry, H_tot, L,
                    p1, P1, y1, p2, P2_tri, y2_tri, P2_rect, y2_rect, P2, p3, P3, y3, p4, P4, y4, sumP, MO,
                    w1, x1, w2, x2, w3, x3, w4, x4, w5, x5, w6, x6, w7, x7, w8, x8,
                    sumV, MR, sumV_perm, MR_perm, sumV_net, MR_net,
                    u_toe, u_heel, U, x_U, M_U,
                    cases, LC1, LC2, govOT, govSL, govQ, govIncl, inclOn,
                    FS_ot, FS_slide, X_bar, e, B6, isMiddleThird, q_max, q_min,
                    B_eff, bearingMode, peakAt, bearingValid,
                    okOT, okSlide, okBear, okBearQ, okIncl, okEcc,
                    W5_dry, W5_wet,
                    N_piles, x_cg_pile, sum_d2, pileGeomIssues, pileGeomOK, pile_results, V_shear_pile, V_shear_pile_n,
                    shearCap, shearFromBroms, shearCapValid, shearRatio, shearRatioN,
                    fricGov, H_fric_sys, R_slide_sys, util_slide_sys, P_grp_gov,
                    R_slide_sys_n, util_slide_n,
                    pc1, pc2, govPile, okPileComp, okPileTen, okPileShear,
                    ks_raft, Kp_raft, raftMode, robustF, raftGov, raftS, raftN,
                    okRaftSettle, okRaftQ, okRaftContact, okRaftSolve,
                    V_pile, P_pile, M_cg_pile, V_design_sp, M_design_sp, P_design_sp
                };
            }, [soil, base, surcharge, geom, designLength, pile, pileRows,
                pressureMode, useUplift, upliftMode, fsOtReq, fsSlideReq, gamma_conc, safety, lat, lateral, raft]);

            const handleNum = (setter, field) => (e) => {
                setter(prev => ({ ...prev, [field]: parseFloat(e.target.value) || 0 }));
            };

            const handlePileNum = (field) => (e) => {
                setPileType('custom');
                setPile(prev => ({ ...prev, [field]: parseFloat(e.target.value) || 0 }));
            };

            /* S_L เป็นการจัดวาง ไม่ใช่คุณสมบัติของเข็ม จึงไม่เปลี่ยนชนิดเข็มเป็น custom */
            const handlePileSpacing = (e) => {
                const v = parseFloat(e.target.value);
                if (v > 0) setPile(prev => ({ ...prev, spacingL: v }));
            };

            const handlePileTypeChange = (e) => {
                const val = e.target.value;
                setPileType(val);
                if (val !== 'custom') {
                    setPile(prev => ({
                        ...prev,
                        allowComp: pileProfiles[val].comp,
                        allowTen: pileProfiles[val].ten,
                        allowShear: pileProfiles[val].shear
                    }));
                    setLat(prev => ({
                        ...prev,
                        D: pileProfiles[val].D,
                        di: pileProfiles[val].di,
                        shape: pileProfiles[val].shape
                    }));
                }
            };

            const handleRaft = (field) => (e) =>
                setRaft(prev => Object.assign({}, prev, { [field]: parseFloat(e.target.value) || 0 }));

            const handleLat = (field) => (e) => {
                const v = e.target.value;
                setLat(prev => Object.assign({}, prev, { [field]: (v === 'clay' || v === 'sand' || v === 'fixed' ||
                    v === 'free' || v === 'loose' || v === 'medium' || v === 'dense' || v === 'square' || v === 'circle')
                    ? v : (parseFloat(v) || 0) }));
            };

            /* ═══ ผลตรวจที่ต้องผ่านทั้งกรณีออกแบบและกรณีทนทาน ═══
               คืนข้อความที่ระบุว่ากรณีไหนไม่ผ่าน ไม่ใช่พิมพ์ค่าพิกัดคู่กับตัวเลขกรณีออกแบบ
               ซึ่งทำให้อ่านแล้วขัดกันเองเมื่อกรณีออกแบบผ่านแต่กรณีทนทานไม่ผ่าน */
            const checkResult = (design, robust, cap, capR, twoCase) => {
                if (!(cap > 0)) return { ok: false, text: 'ยังไม่ได้กำหนดพิกัด' };
                if (design > cap) return { ok: false,
                    text: `กรณีออกแบบ ${design.toFixed(0)} \u003E ${cap.toFixed(0)}` };
                if (twoCase && robust > capR) return { ok: false,
                    text: `กรณีทนทาน ${robust.toFixed(0)} \u003E ${capR.toFixed(0)}` };
                return { ok: true, text: `\u2264 ${cap.toFixed(0)} (ผ่าน)` };
            };

            const addPileRow = () => setPileRows([...pileRows, parseFloat(((geom.C + geom.D + geom.F)/2).toFixed(2))]);
            /* ต้องเหลืออย่างน้อย 2 แถว มิฉะนั้น Σd² = 0 และโมเมนต์จะหายไปเงียบๆ */
            const removePileRow = (index) => { if (pileRows.length > 2) setPileRows(pileRows.filter((_, i) => i !== index)); };
            const updatePileRow = (index, value) => {
                const newRows = [...pileRows];
                newRows[index] = parseFloat(value) || 0;
                setPileRows(newRows);
            };

            const GlobalNav = () => (
                <div className="bg-slate-900 text-slate-300 text-sm py-2 px-4 flex flex-col sm:flex-row gap-2 justify-between sm:items-center shadow-md no-print">
                    <div className="flex items-center space-x-2">
                        <svg className="w-5 h-5 text-sky-400" fill="currentColor" viewBox="0 0 20 20"><path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>
                        <span className="font-semibold text-white tracking-wide">STRUCTURAL APPS</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">

                        {/* สถานะการบันทึก */}
                        {store.available ? (
                            <label className="flex items-center gap-1.5 cursor-pointer bg-slate-800 hover:bg-slate-700 rounded px-2 py-1.5 transition"
                                   title="บันทึกพารามิเตอร์ล่าสุดไว้ในเครื่องนี้ เปิดหน้าใหม่จะได้ค่าเดิม">
                                <input type="checkbox" className="w-3.5 h-3.5 accent-emerald-500 rounded"
                                       checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} />
                                <span className="text-[11px] sm:text-xs whitespace-nowrap">
                                    {autoSave
                                        ? <span className="text-emerald-400">บันทึกอัตโนมัติ{savedAt ? ' \u00B7 ' + fmtTime(savedAt) : ''}</span>
                                        : <span className="text-slate-400">ปิดการบันทึก</span>}
                                </span>
                            </label>
                        ) : (
                            <span className="text-[11px] text-amber-400 px-2" title="เบราว์เซอร์ปิดการเก็บข้อมูล หรืออยู่ในโหมดส่วนตัว">
                                บันทึกไม่ได้ในเบราว์เซอร์นี้
                            </span>
                        )}

                        <button onClick={exportJSON} title="ส่งออกพารามิเตอร์เป็นไฟล์ .json เก็บไว้กับแฟ้มโครงการ"
                            className="bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium py-1.5 px-2.5 rounded flex items-center transition">
                            <svg className="w-4 h-4 sm:mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                            <span className="text-xs ml-1 sm:ml-0">ส่งออก</span>
                        </button>

                        <input id="rw-import-file" type="file" accept=".json,application/json" className="hidden" onChange={importJSON} />
                        <label htmlFor="rw-import-file" title="นำเข้าพารามิเตอร์จากไฟล์ .json ที่เคยส่งออกไว้"
                            className="bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium py-1.5 px-2.5 rounded flex items-center transition cursor-pointer">
                            <svg className="w-4 h-4 sm:mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                            <span className="text-xs ml-1 sm:ml-0">นำเข้า</span>
                        </label>


                        <button onClick={exportWord} disabled={busyWord} title="ดาวน์โหลดรายงานทั้งหมดเป็นไฟล์ Word แก้ไขต่อได้"
                            className="bg-sky-700 hover:bg-sky-600 disabled:bg-slate-600 disabled:cursor-wait text-white font-medium py-1.5 px-2.5 rounded flex items-center transition shadow-sm">
                            <svg className="w-4 h-4 sm:mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                            <span className="text-xs ml-1 sm:ml-0">{busyWord ? 'กำลังสร้าง...' : 'Word'}</span>
                        </button>

                        <button onClick={() => window.print()} className="bg-blue-500 hover:bg-blue-600 text-white font-medium py-1.5 px-3 rounded flex items-center transition shadow-sm">
                            <svg className="w-4 h-4 sm:mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                            <span className="text-xs sm:text-sm ml-1 sm:ml-0">พิมพ์ A4</span>
                        </button>
                        <button onClick={resetAll} title="ล้างค่าที่บันทึกไว้ กลับไปใช้ค่าเริ่มต้นทั้งหมด"
                            className="ml-2 sm:ml-3 border border-rose-400/60 text-rose-200 hover:bg-rose-700 hover:text-white font-medium py-1.5 px-2.5 rounded flex items-center transition">
                            <svg className="w-4 h-4 sm:mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                            <span className="text-xs ml-1 sm:ml-0">ล้างค่า</span>
                        </button>
                    </div>
                </div>
            );

            const InteractivePreview = () => {
                const B = geom.C + geom.D + geom.F;
                const H_tot = geom.H + geom.T1;
                const svgW = 350;
                const svgH_total = 380;
                
                const scale = Math.min(210 / Math.max(B, 0.1), 220 / Math.max(H_tot, 0.1));
                
                const svgC = geom.C * scale;
                const svgD = geom.D * scale;
                const svgG = geom.G * scale;
                const svgF = geom.F * scale;
                const svgH = geom.H * scale;
                const svgT1 = geom.T1 * scale;
                const svgB = B * scale;

                const x0 = 95 + (210 - svgB) / 2;   /* เว้นซ้าย 95 สำหรับป้าย H และ T1 */
                const y0 = 260;

                const p1 = `${x0},${y0}`; 
                const p2 = `${x0 + svgB},${y0}`; 
                const p3 = `${x0 + svgB},${y0 - svgT1}`; 
                const p4 = `${x0 + svgC + svgD},${y0 - svgT1}`; 
                const p5 = `${x0 + svgC + svgG},${y0 - svgT1 - svgH}`; 
                const p6 = `${x0 + svgC},${y0 - svgT1 - svgH}`; 
                const p7 = `${x0 + svgC},${y0 - svgT1}`; 
                const p8 = `${x0},${y0 - svgT1}`; 
                const wallPolygon = `${p1} ${p2} ${p3} ${p4} ${p5} ${p6} ${p7} ${p8}`;

                return (
                    <svg viewBox={`0 0 ${svgW} ${svgH_total}`} className="w-full h-auto mt-2 drop-shadow-sm">
                        <line x1="20" y1={y0 - svgT1 - svgH} x2={svgW - 20} y2={y0 - svgT1 - svgH} stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4,4" />
                        <text x={svgW - 20} y={y0 - svgT1 - svgH - 6} fill="#64748b" fontSize="11" textAnchor="end">ระดับผิวดิน</text>

                        <line x1="20" y1={y0} x2={svgW - 20} y2={y0} stroke="#475569" strokeWidth="1.5" />
                        
                        {geom.waterDepth < geom.H && (
                            <g>
                                <line x1={x0 - 15} y1={y0 - svgT1 - svgH + (geom.waterDepth * scale)} x2={x0 + svgB + 15} y2={y0 - svgT1 - svgH + (geom.waterDepth * scale)} stroke="#0ea5e9" strokeWidth="1.5" strokeDasharray="3,3" />
                                <text x={x0 + svgB + 20} y={y0 - svgT1 - svgH + (geom.waterDepth * scale)} fill="#0ea5e9" fontSize="10" dominantBaseline="middle">น้ำ</text>
                            </g>
                        )}

                        {pile.usePiles && pileRows.map((x, i) => (
                            <g key={`pile-${i}`}>
                                <rect x={x0 + x * scale - 6} y={y0} width="12" height="50" fill="#cbd5e1" stroke="#64748b" strokeWidth="1.5" />
                                <path d={`M ${x0 + x * scale - 6} ${y0 + 50} L ${x0 + x * scale} ${y0 + 65} L ${x0 + x * scale + 6} ${y0 + 50} Z`} fill="#cbd5e1" stroke="#64748b" strokeWidth="1.5" />
                            </g>
                        ))}

                        <polygon points={wallPolygon} fill="#e2e8f0" stroke="#334155" strokeWidth="2" strokeLinejoin="round" />

                        <g stroke="#64748b" strokeWidth="1" fill="#475569" fontSize="11" fontFamily="sans-serif" textAnchor="middle">
                            <line x1={x0} y1={y0 + 25} x2={x0 + svgB} y2={y0 + 25} />
                            <line x1={x0} y1={y0 + 20} x2={x0} y2={y0 + 30} />
                            <line x1={x0 + svgB} y1={y0 + 20} x2={x0 + svgB} y2={y0 + 30} />
                            <text x={x0 + svgB/2} y={y0 + 40}>B = {B.toFixed(2)}</text>

                            <line x1={x0} y1={y0 + 10} x2={x0 + svgB} y2={y0 + 10} />
                            <line x1={x0} y1={y0 + 6} x2={x0} y2={y0 + 14} />
                            {geom.C > 0 && <line x1={x0 + svgC} y1={y0 + 6} x2={x0 + svgC} y2={y0 + 14} />}
                            <line x1={x0 + svgC + svgD} y1={y0 + 6} x2={x0 + svgC + svgD} y2={y0 + 14} />
                            <line x1={x0 + svgB} y1={y0 + 6} x2={x0 + svgB} y2={y0 + 14} />
                            {geom.C > 0 && <text x={x0 + svgC/2} y={y0 - 4} fill="#0f172a">C={geom.C}</text>}
                            <text x={x0 + svgC + svgD/2} y={y0 - 4} fill="#0f172a">D={geom.D}</text>
                            <text x={x0 + svgC + svgD + svgF/2} y={y0 - 4} fill="#0f172a">F={geom.F}</text>

                            <line x1={x0 + svgC} y1={y0 - svgT1 - svgH - 10} x2={x0 + svgC + svgG} y2={y0 - svgT1 - svgH - 10} />
                            <line x1={x0 + svgC} y1={y0 - svgT1 - svgH - 14} x2={x0 + svgC} y2={y0 - svgT1 - svgH - 6} />
                            <line x1={x0 + svgC + svgG} y1={y0 - svgT1 - svgH - 14} x2={x0 + svgC + svgG} y2={y0 - svgT1 - svgH - 6} />
                            <text x={x0 + svgC + svgG/2} y={y0 - svgT1 - svgH - 16}>G={geom.G}</text>

                            <line x1={x0 - 15} y1={y0 - svgT1} x2={x0 - 15} y2={y0 - svgT1 - svgH} />
                            <line x1={x0 - 19} y1={y0 - svgT1} x2={x0 - 11} y2={y0 - svgT1} />
                            <line x1={x0 - 19} y1={y0 - svgT1 - svgH} x2={x0 - 11} y2={y0 - svgT1 - svgH} />
                            <text x={x0 - 20} y={y0 - svgT1 - svgH/2} textAnchor="end" dominantBaseline="middle">H = {geom.H}</text>

                            <line x1={x0 - 15} y1={y0} x2={x0 - 15} y2={y0 - svgT1} />
                            <line x1={x0 - 19} y1={y0} x2={x0 - 11} y2={y0} />
                            <text x={x0 - 20} y={y0 - svgT1/2} textAnchor="end" dominantBaseline="middle">T1={geom.T1}</text>
                        </g>
                    </svg>
                );
            };

            /* ═══ ตรวจค่าที่กรอก: ไม่หยุดการคำนวณ แต่เตือนค่าที่ทำให้ผลผิดความหมาย ═══ */
            const inputIssues = (() => {
                const out = [];
                if (!(geom.H > 0))  out.push('ความสูง H ต้องมากกว่า 0');
                if (!(geom.T1 > 0)) out.push('ความหนาฐาน T1 ต้องมากกว่า 0');
                if (!(geom.D > 0))  out.push('กว้างฐานล่าง D ต้องมากกว่า 0');
                if (geom.C < 0)     out.push('ยื่นหน้า Toe (C) ติดลบไม่ได้');
                if (geom.F < 0)     out.push('ยื่นหลัง Heel (F) ติดลบไม่ได้');
                if (geom.G < 0)     out.push('กว้างยอดกำแพง G ติดลบไม่ได้');
                if (geom.G > geom.D) out.push('กว้างยอดกำแพง G (' + geom.G + ') มากกว่ากว้างฐานล่าง D (' + geom.D + ') ทำให้นับน้ำหนักซ้อน');
                if (geom.waterDepth < 0) out.push('ระดับน้ำจากผิวดินติดลบไม่ได้');
                if (!(soil.gamma_c > 0)) out.push('\u03B3c ต้องมากกว่า 0');
                if (!(soil.gamma_sat > 1000)) out.push('\u03B3sat (' + soil.gamma_sat + ') ต้องมากกว่า \u03B3w = 1000 มิฉะนั้น \u03B3sub \u2264 0');
                else if (soil.gamma_sat < soil.gamma_c) out.push('\u03B3sat น้อยกว่า \u03B3c ซึ่งผิดปกติ');
                if (!(gamma_conc > 0)) out.push('\u03B3concrete ต้องมากกว่า 0');
                if (surcharge < 0) out.push('Surcharge ติดลบไม่ได้');
                if (!(base.q_allow > 0)) out.push('q_allow ต้องมากกว่า 0');
                if (!(fsOtReq > 0) || !(fsSlideReq > 0)) out.push('เกณฑ์ F.S. ต้องมากกว่า 0');
                return out.concat(calc.pileGeomIssues);
            })();

            const IssueList = (issues, title) => issues.length === 0 ? null : (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-sm print:break-inside-avoid">
                    <div className="font-bold mb-1">{title}</div>
                    <ul className="list-disc pl-5 space-y-0.5 text-xs">
                        {issues.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                </div>
            );

            const TabInputs = () => (
                <div className="mb-6 space-y-6 print:space-y-4 animate-[fadeIn_0.3s_ease-in-out]">
                <div className="flex flex-col lg:flex-row items-start gap-6 print:block">
                    <div className="flex-1 w-full space-y-4 print:space-y-3">
                        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 no-print">
                            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3">ข้อมูลโครงการ (แสดงในหัวรายงาน)</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {[['name', 'ชื่อโครงการ'], ['by', 'ผู้คำนวณ'], ['checker', 'ผู้ตรวจสอบ']].map(f => (
                                    <label key={f[0]} className="flex flex-col text-xs text-slate-600 gap-1">
                                        <span>{f[1]}</span>
                                        <input type="text" value={project[f[0]]} maxLength={120}
                                            onChange={(e) => { const v = e.target.value; setProject(prev => Object.assign({}, prev, { [f[0]]: v })); }}
                                            className="p-1.5 border border-slate-300 rounded text-sm bg-white focus:outline-none focus:ring-1 focus:ring-blue-500" />
                                    </label>
                                ))}
                            </div>
                        </div>
                        {IssueList(inputIssues, 'ตรวจพบค่าที่กรอกผิดปกติ ' + inputIssues.length + ' รายการ')}
                        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 print:p-4 print:break-inside-avoid">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-100 pb-3 mb-4 print:mb-3">
                                <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-2 sm:mb-0">มิติโครงสร้างกำแพงกันดิน (Wall Dimensions)</h3>
                                <span className="text-xs text-slate-600 font-medium bg-slate-100 print:bg-transparent px-3 py-1 rounded-full border border-slate-200 print:border-none">ความกว้างฐานรวม (B) = <span className="font-bold text-blue-600">{calc.B.toFixed(2)} ม.</span></span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-2">
                                <InputRow label="สูง (H)" value={geom.H} onChange={handleNum(setGeom, 'H')} unit="ม." />
                                <InputRow label="ยื่นหน้า Toe (C)" value={geom.C} onChange={handleNum(setGeom, 'C')} unit="ม." />
                                <InputRow label="กว้างยอดกำแพง (G)" value={geom.G} onChange={handleNum(setGeom, 'G')} unit="ม." />
                                <InputRow label="ระดับน้ำจากผิวดิน" value={geom.waterDepth} onChange={handleNum(setGeom, 'waterDepth')} unit="ม." bgClass="bg-blue-50 border-blue-100 print:bg-transparent print:border-transparent" />
                                <InputRow label="หนาฐาน (T1)" value={geom.T1} onChange={handleNum(setGeom, 'T1')} unit="ม." />
                                <InputRow label="กว้างฐานล่าง (D)" value={geom.D} onChange={handleNum(setGeom, 'D')} unit="ม." />
                                <InputRow label="ยื่นหลัง Heel (F)" value={geom.F} onChange={handleNum(setGeom, 'F')} unit="ม." />
                            </div>
                        </div>

                        <div className="hidden print:flex flex-col items-center break-inside-avoid border border-slate-200 rounded-xl p-3">
                            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-1">รูปตัดกำแพง</h3>
                            <div className="w-full max-w-[300px]">{InteractivePreview()}</div>
                        </div>
                        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 print:p-4 print:break-inside-avoid">
                            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-4 border-b border-slate-100 pb-3 print:mb-3">พารามิเตอร์การออกแบบดินและน้ำหนัก (Soil & Load Parameters)</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-2">
                                <InputRow label={<span>&gamma;<Sub text="c"/> (กดทับ)</span>} value={soil.gamma_c} onChange={handleNum(setSoil, 'gamma_c')} unit={<span>กก./ม.&sup3;</span>} />
                                <InputRow label={<span>&gamma;<Sub text="sat"/> (อิ่มตัว)</span>} value={soil.gamma_sat} onChange={handleNum(setSoil, 'gamma_sat')} unit={<span>กก./ม.&sup3;</span>} />
                                <InputRow label="ความยาวคำนวณ (L)" value={designLength} min={0} minExclusive onChange={(e) => setDesignLength(parseFloat(e.target.value)||1)} unit="ม." />
                                
                                <InputRow label={<span>มุมเสียดทานดินถม &phi;<Sub text="backfill"/></span>} value={soil.phi_backfill} onChange={handleNum(setSoil, 'phi_backfill')} unit="องศา" warning={(soil.phi_backfill < 15 || soil.phi_backfill > 45) ? "ค่าแปลก" : null} />
                                <InputRow label={<span>มุมเสียดทานดินใต้ฐาน &phi;<Sub text="base"/></span>} value={soil.phi_base} onChange={handleNum(setSoil, 'phi_base')} unit="องศา" warning={(soil.phi_base < 15 || soil.phi_base > 45) ? "ค่าแปลก" : null} />
                                
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between py-2 px-3 rounded-md transition-colors border border-transparent bg-slate-50 print:flex-row print:items-center print:py-1 print:px-1">
                                    <span className="text-slate-700 text-sm mb-1 sm:mb-0 mr-2 flex-1 leading-tight whitespace-nowrap">สัมประสิทธิ์ไถล (f)</span>
                                    <div className="flex items-center flex-shrink-0 self-start sm:self-auto">
                                        <div className="w-20 sm:w-24 p-1.5 border border-slate-300 rounded text-right text-sm bg-slate-100 text-blue-700 font-bold shadow-sm print:shadow-none print:p-1 print:border-none print:bg-transparent">
                                            {calc.f_calc.toFixed(3)}
                                        </div>
                                        <span className="text-slate-500 ml-2 text-[10px] whitespace-nowrap min-w-[2.5rem] text-left leading-tight">tan(&delta;)<br/>&delta; = {calc.delta_deg.toFixed(1)}&deg;</span>
                                    </div>
                                </div>

                                <InputRow label="Surcharge (จร)" value={surcharge} onChange={(e) => setSurcharge(parseFloat(e.target.value)||0)} unit={<span>กก./ม.&sup2;</span>} bgClass="bg-amber-50 border-amber-100 print:bg-transparent print:border-transparent" />
                                <InputRow label={<span>q<Sub text="allow"/> ดินเดิม</span>} value={base.q_allow} onChange={handleNum(setBase, 'q_allow')} unit={<span>กก./ม.&sup2;</span>} />
                                <InputRow label={<span>&gamma;<Sub text="concrete"/></span>} value={gamma_conc} onChange={(e) => setGammaConc(parseFloat(e.target.value) || 0)} unit={<span>กก./ม.&sup3;</span>} />
                            </div>
                        </div>

                        {/* ═══ สมมติฐานการวิเคราะห์ (แก้ไขประเด็น C1, C4, C6 + เกณฑ์ F.S.) ═══ */}
                        <div className="bg-white rounded-xl shadow-sm border-t-4 border-rose-500 border-x border-b border-slate-200 p-5 print:p-4">
                            <h3 className="text-sm font-bold text-rose-800 uppercase tracking-wider mb-4 border-b border-rose-100 pb-3 print:mb-3">สมมติฐานการวิเคราะห์ (Analysis Assumptions)</h3>

                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

                                {/* ── แรงดันดิน ── */}
                                <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                    <h4 className="text-sm font-bold text-slate-700 mb-3 border-b border-slate-200 pb-2 print:pb-1">1. สัมประสิทธิ์แรงดันดิน</h4>
                                    <select
                                        className="w-full text-sm p-2 border border-slate-300 rounded bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-400 no-print"
                                        value={pressureMode}
                                        onChange={(e) => setPressureMode(e.target.value)}>
                                        <option value="auto">อัตโนมัติ (K&#8320; เมื่อใช้เสาเข็ม / K&#8336; เมื่อไม่ใช้)</option>
                                        <option value="ka">K&#8336; Active = tan&sup2;(45 - &phi;/2)</option>
                                        <option value="k0">K&#8320; At-rest = 1 - sin &phi;</option>
                                    </select>
                                    <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <div className="text-slate-500 leading-relaxed">K&#8336;</div>
                                            <div className="font-bold text-slate-700">{calc.K_active.toFixed(3)}</div>
                                        </div>
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <div className="text-slate-500 leading-relaxed">K&#8320;</div>
                                            <div className="font-bold text-slate-700">{calc.K_rest.toFixed(3)}</div>
                                        </div>
                                        <div className="bg-rose-50 print:bg-transparent p-2 rounded border border-rose-200">
                                            <div className="text-rose-500">ที่ใช้จริง</div>
                                            <div className="font-bold text-rose-700">{calc.Ka.toFixed(3)}</div>
                                        </div>
                                    </div>
                                    <div className="mt-2 text-[11px] leading-snug text-slate-500">
                                        กำลังใช้ <strong className="text-rose-700">{calc.K_mode === 'k0' ? 'K₀ (At-rest)' : 'Kₐ (Active)'}</strong>
                                        {calc.K_mode === 'k0'
                                            ? ' — กำแพงถูกยึดไม่ให้ขยับ จึงยังไม่เกิดสภาวะ Active'
                                            : ' — สมมติว่ากำแพงขยับได้ราว 0.001-0.004H'}
                                    </div>
                                    {pile.usePiles && calc.K_mode === 'ka' && (
                                        <div className="mt-2 text-[11px] leading-snug bg-rose-50 border border-rose-200 text-rose-700 rounded p-2 no-print">
                                            <strong>คำเตือน:</strong> เปิดใช้เสาเข็มอยู่แต่เลือก K&#8336; กำแพงบนเสาเข็มขยับไม่พอที่จะเกิดสภาวะ Active
                                            แรงผลักจะถูกประเมินต่ำไปราว {(100 * (calc.K_rest / Math.max(calc.K_active, 1e-9) - 1)).toFixed(0)}%
                                        </div>
                                    )}
                                </div>

                                {/* ── Uplift ── */}
                                <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                    <h4 className="text-sm font-bold text-slate-700 mb-3 border-b border-slate-200 pb-2 print:pb-1">2. แรงดันน้ำยกใต้ฐานราก (Uplift)</h4>
                                    <label className="flex items-center space-x-3 cursor-pointer mb-3">
                                        <input type="checkbox" className="w-5 h-5 accent-rose-600 rounded"
                                            checked={useUplift}
                                            onChange={(e) => setUseUplift(e.target.checked)} />
                                        <span className="text-sm text-slate-700 font-medium">คิดแรงดันน้ำยกใต้ฐานราก</span>
                                    </label>
                                    <select
                                        className="w-full text-sm p-2 border border-slate-300 rounded bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-400 disabled:bg-slate-100 disabled:text-slate-400 no-print"
                                        value={upliftMode} disabled={!useUplift}
                                        onChange={(e) => setUpliftMode(e.target.value)}>
                                        <option value="full">เต็มค่า สม่ำเสมอ (ไม่มีระบบระบายน้ำ)</option>
                                        <option value="seepage">สามเหลี่ยม ลดเป็น 0 ที่ Toe (มีชั้นระบายน้ำ)</option>
                                    </select>
                                    <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <div className="text-slate-500 leading-relaxed">u ที่ Toe</div>
                                            <div className="font-bold text-slate-700">{calc.u_toe.toFixed(0)}</div>
                                        </div>
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <div className="text-slate-500 leading-relaxed">u ที่ Heel</div>
                                            <div className="font-bold text-slate-700">{calc.u_heel.toFixed(0)}</div>
                                        </div>
                                        <div className="bg-rose-50 print:bg-transparent p-2 rounded border border-rose-200">
                                            <div className="text-rose-500">U รวม</div>
                                            <div className="font-bold text-rose-700">{calc.U.toFixed(0)} กก.</div>
                                        </div>
                                    </div>
                                    {!useUplift && calc.h_w > 0 && (
                                        <div className="mt-2 text-[11px] leading-snug bg-rose-50 border border-rose-200 text-rose-700 rounded p-2 no-print">
                                            <strong>คำเตือน:</strong> มีน้ำสูง {calc.h_w.toFixed(2)} ม. เหนือก้นฐานราก แต่ปิดการคิด Uplift อยู่
                                            การใช้ &gamma;<Sub text="sat"/> คิดน้ำหนักดินโดยไม่ใส่ Uplift = นับน้ำหนักน้ำเป็นแรงต้าน ผลลัพธ์จะไม่ปลอดภัย
                                        </div>
                                    )}
                                    {useUplift && calc.U > 0 && (
                                        <div className="mt-2 text-[11px] leading-snug text-slate-500">
                                            U = {(100 * calc.U / Math.max(calc.sumV, 1e-9)).toFixed(0)}% ของ &Sigma;V &nbsp;|&nbsp; แขนโมเมนต์ x<Sub text="U"/> = {calc.x_U.toFixed(3)} ม.
                                        </div>
                                    )}
                                </div>

                                {/* ── เกณฑ์ F.S. ── */}
                                <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                    <h4 className="text-sm font-bold text-slate-700 mb-3 border-b border-slate-200 pb-2 print:pb-1">3. เกณฑ์อัตราส่วนความปลอดภัย</h4>
                                    <InputRow label="F.S. พลิกคว่ำ ขั้นต่ำ" value={fsOtReq} onChange={(e) => setFsOtReq(parseFloat(e.target.value) || 0)} unit="" />
                                    <InputRow label="F.S. ลื่นไถล ขั้นต่ำ" value={fsSlideReq} onChange={(e) => setFsSlideReq(parseFloat(e.target.value) || 0)} unit="" />
                                    <div className="mt-3 space-y-2 text-xs text-slate-700">
                                        <label className="flex flex-col gap-1">
                                            <span className="font-semibold">วิธีคิด F.S. พลิกคว่ำเมื่อมีแรงยก<Ref id="R9"/></span>
                                            <select className="w-full text-xs p-1.5 border border-slate-300 rounded bg-white" value={safety.otMethod}
                                                onChange={(e) => { const v = e.target.value; setSafety(prev => Object.assign({}, prev, { otMethod: v })); }}>
                                                <option value="add">&Sigma;M&#7523; / (&Sigma;M&#8338; + M&#7524;) แรงยกเป็นโมเมนต์พลิก (ปลอดภัย)</option>
                                                <option value="subtract">(&Sigma;M&#7523; - M&#7524;) / &Sigma;M&#8338; หักจากโมเมนต์ต้าน (แบบเดิม)</option>
                                            </select>
                                        </label>
                                        <label className="flex flex-col gap-1">
                                            <span className="font-semibold">มุมเสียดทานก้นฐาน &delta; / &phi;<sub>base</sub><Ref id="R10"/></span>
                                            <select className="w-full text-xs p-1.5 border border-slate-300 rounded bg-white" value={String(safety.deltaRatio)}
                                                onChange={(e) => { const v = Number(e.target.value); setSafety(prev => Object.assign({}, prev, { deltaRatio: v })); }}>
                                                <option value={String(2 / 3)}>&delta; = &#8532;&phi; (ปลอดภัย)</option>
                                                <option value="0.5">&delta; = &frac12;&phi; (ฐานเรียบ เช่น คอนกรีตสำเร็จ)</option>
                                                <option value="1">&delta; = &phi; (แบบเดิม ผิวหยาบ หล่อบนดิน)</option>
                                            </select>
                                        </label>
                                        <label className="flex flex-col gap-1">
                                            <span className="font-semibold">แรงแบกทานเมื่อแรงลัพธ์เอียง (q&prime; = V/B&prime;L &le; i &times; q<sub>allow</sub>)<Ref id="R32"/></span>
                                            <select className="w-full text-xs p-1.5 border border-slate-300 rounded bg-white" value={safety.bearingIncl}
                                                onChange={(e) => { const v = e.target.value; setSafety(prev => Object.assign({}, prev, { bearingIncl: v })); }}>
                                                <option value="gamma">i = (1 - &theta;/&phi;)&sup2; ดินทราย/ฐานตื้น (ปลอดภัย)</option>
                                                <option value="q">i = (1 - &theta;/90&deg;)&sup2; ดินเหนียว/ฐานฝังลึก</option>
                                                <option value="none">ไม่ตรวจ เทียบ q&#8344;&#8336;&#8339; อย่างเดียว (แบบเดิม)</option>
                                            </select>
                                        </label>
                                        <InputRow label={<span>แรงยึดเกาะก้นฐาน c<Sub text="a"/></span>} value={safety.adhesion} min={0}
                                            onChange={(e) => { const v = parseFloat(e.target.value) || 0; setSafety(prev => Object.assign({}, prev, { adhesion: v })); }}
                                            unit={<span>กก./ม.&sup2;</span>} />
                                    </div>
                                    <div className="mt-2 text-[11px] leading-snug text-slate-500">
                                        ตำราส่วนใหญ่ (Das, Bowles) ใช้ F.S. พลิกคว่ำ 2.0-3.0 สำหรับดินถมไม่มีแรงยึดเกาะ
                                        และ 1.5 สำหรับลื่นไถล โปรดยืนยันกับมาตรฐานที่ใช้บังคับในงานของท่าน
                                        ค่าเริ่มต้นรุ่นนี้เปลี่ยนจากรุ่นก่อน: เกณฑ์พลิกคว่ำ 1.5 &rarr; 2.0, &delta; = &phi; &rarr; &#8532;&phi;
                                        คิดแรงยกเป็นโมเมนต์พลิก และตรวจแรงแบกทานด้วย B&prime; กับตัวคูณแรงเอียง ค่า c<Sub text="a"/> ควรใช้เฉพาะดินเหนียวที่มีผลทดสอบ
                                    </div>
                                </div>

                                {/* ── กรณีบรรทุก ── */}
                                <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                    <h4 className="text-sm font-bold text-slate-700 mb-3 border-b border-slate-200 pb-2 print:pb-1">4. กรณีบรรทุกที่ตรวจสอบ<Ref id="J4"/></h4>
                                    <div className="text-xs text-slate-600 space-y-2">
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <strong className="text-slate-700">LC1:</strong> คิด Surcharge จร ทั้งด้านผลักและด้านต้าน
                                        </div>
                                        <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200">
                                            <strong className="text-slate-700">LC2:</strong> คิด Surcharge จร เฉพาะด้านผลัก (ตัด W<Sub text="8"/> ออกจากแรงต้าน)
                                        </div>
                                    </div>
                                    <div className="mt-2 text-[11px] leading-snug text-slate-500">
                                        น้ำหนักจรหายไปเมื่อไหร่ก็ได้ จึงพึ่งเป็นแรงต้านไม่ได้ โปรแกรมคำนวณทั้งสองกรณี
                                        แล้วใช้ค่าที่วิกฤตที่สุดในการตัดสินทุกหัวข้อโดยอัตโนมัติ
                                    </div>
                                </div>
                            </div>
                        </div>

                    </div>

                    {/* ฝั่งขวา: พรีวิว Interactive แบบเกาะหน้าจอ (Sticky) และแสดงในหน้า Print */}
                    <div className="w-full lg:w-[320px] xl:w-[400px] flex-shrink-0 print:hidden lg:sticky lg:top-6">
                        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 print:p-4 flex flex-col items-center print:break-inside-avoid">
                            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-2 border-b border-slate-100 pb-3 w-full text-center">พรีวิวรูปตัด (Interactive Preview)</h3>
                            {InteractivePreview()}
                            <div className="mt-4 text-[11px] text-slate-500 text-center w-full bg-slate-50 p-2 rounded border border-slate-100 print:bg-transparent print:border-none print:p-0">
                                * รูปตัดนี้จำลองสัดส่วนอัตโนมัติตามพารามิเตอร์ที่คุณกรอก
                            </div>
                        </div>
                    </div>
                </div>
                    <div className="bg-white rounded-xl shadow-sm border-t-4 border-indigo-500 border-x border-b border-slate-200 p-5 print:p-4">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-indigo-100 pb-3 mb-4 print:mb-3">
                            <label className="flex items-center space-x-3 cursor-pointer">
                                <input 
                                    type="checkbox" 
                                    className="w-5 h-5 accent-indigo-600 rounded text-indigo-600 focus:ring-indigo-500"
                                    checked={pile.usePiles} 
                                    onChange={(e) => setPile(prev => ({...prev, usePiles: e.target.checked}))} 
                                />
                                <h3 className="text-sm font-bold text-indigo-800 uppercase tracking-wider">ระบบฐานรากเสาเข็ม (Pile Foundation)</h3>
                            </label>
                            {pile.usePiles && <span className="text-xs text-slate-500 mt-2 sm:mt-0 no-print">*วิเคราะห์เสาเข็มแกน X แบบ Dynamic</span>}
                        </div>
                        
                        {pile.usePiles && (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 print:gap-6">
                                <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                    <h4 className="text-sm font-bold text-slate-700 mb-4 print:mb-2 border-b pb-2 print:border-none print:pb-0">1. พิกัดจัดวางเสาเข็ม (Coordinates)</h4>
                                    <div className="space-y-2">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between py-2 px-3 hover:bg-white rounded-md transition-colors border border-transparent hover:border-slate-200 shadow-sm hover:shadow">
                                            <span className="text-slate-700 text-sm mb-1 sm:mb-0 mr-3 flex-1 leading-tight">ระยะห่างตามแนวยาว (S<Sub text="L"/>)</span>
                                            <div className="flex items-center flex-shrink-0 self-start sm:self-auto">
                                                <NumInput className="w-20 sm:w-24 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 text-sm bg-white print:border-slate-300 print:shadow-none" value={pile.spacingL} min={0} minExclusive onChange={handlePileSpacing} />
                                                <span className="text-slate-500 mx-2 text-sm w-4">ม.</span>
                                                <div className="w-[28px] h-[28px] no-print flex-shrink-0"></div>
                                            </div>
                                        </div>
                                        
                                        {pileRows.map((x, i) => (
                                            <div key={i} className="flex flex-col sm:flex-row sm:items-center justify-between py-2 px-3 hover:bg-white rounded-md transition-colors border border-transparent hover:border-slate-200 shadow-sm hover:shadow">
                                                <span className="text-slate-700 text-sm mb-1 sm:mb-0 mr-3 flex-1 leading-tight">แถว {i+1} ห่างจาก Toe (x<Sub text={i+1}/>)</span>
                                                <div className="flex items-center flex-shrink-0 self-start sm:self-auto">
                                                    <NumInput className="w-20 sm:w-24 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 text-sm bg-white print:border-slate-300 print:shadow-none" value={x} onChange={(e) => updatePileRow(i, e.target.value)} />
                                                    <span className="text-slate-500 mx-2 text-sm w-4">ม.</span>
                                                    <button onClick={() => removePileRow(i)} disabled={pileRows.length <= 2} className="text-rose-400 hover:text-rose-600 bg-rose-50 hover:bg-rose-100 p-1.5 rounded transition no-print flex-shrink-0 disabled:opacity-30 disabled:cursor-not-allowed" title={pileRows.length <= 2 ? 'ต้องมีเสาเข็มอย่างน้อย 2 แถว' : 'ลบแถวนี้'}>
                                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                        <div className="px-2 pt-3">
                                            <button onClick={addPileRow} className="w-full py-2 border border-dashed border-indigo-300 text-indigo-600 rounded-md hover:bg-indigo-50 transition text-xs font-bold no-print">
                                                + เพิ่มแถวเสาเข็ม (แกน X)
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div>
                                    <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg mb-6 border border-slate-100 print:border-none">
                                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 border-b border-slate-200 pb-2 print:border-none print:pb-0">
                                            <h4 className="text-sm font-bold text-slate-700">2. กำลังรับน้ำหนักปลอดภัย <span className="font-normal text-slate-500">(กก./ต้น)</span></h4>
                                            <select className="text-xs p-1.5 border border-indigo-200 rounded text-indigo-700 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 no-print" value={pileType} onChange={handlePileTypeChange}>
                                                {Object.entries(pileProfiles).map(([k, v]) => (
                                                    <option key={k} value={k}>{v.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        
                                        <div className="grid grid-cols-3 gap-2 sm:gap-4">
                                            <div className="flex flex-col space-y-1 bg-white print:bg-transparent p-2 rounded border border-slate-100 print:border-none">
                                                <span className="text-slate-500 text-[11px] sm:text-xs font-semibold text-center mb-1 leading-tight">แรงกด<br className="hidden sm:block"/>(Compression)</span>
                                                <div className="flex items-center justify-center">
                                                    <NumInput className="w-16 sm:w-20 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm shadow-sm print:shadow-none print:border-slate-300" value={pile.allowComp} onChange={handlePileNum('allowComp')} />
                                                </div>
                                            </div>
                                            <div className="flex flex-col space-y-1 bg-white print:bg-transparent p-2 rounded border border-slate-100 print:border-none">
                                                <span className="text-slate-500 text-[11px] sm:text-xs font-semibold text-center mb-1 leading-tight">แรงถอน<br className="hidden sm:block"/>(Tension)</span>
                                                <div className="flex items-center justify-center">
                                                    <NumInput className="w-16 sm:w-20 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm shadow-sm print:shadow-none print:border-slate-300" value={pile.allowTen} onChange={handlePileNum('allowTen')} />
                                                </div>
                                            </div>
                                            <div className={`flex flex-col space-y-1 p-2 rounded border relative ${calc.shearFromBroms ? 'bg-cyan-50 border-cyan-200' : 'bg-white border-slate-100'} print:bg-transparent print:border-none`}>
                                                <span className="text-slate-500 text-[11px] sm:text-xs font-semibold text-center mb-1 leading-tight">แรงเฉือน<br className="hidden sm:block"/>(Shear)</span>
                                                <div className="flex items-center justify-center">
                                                    {calc.shearFromBroms ? (
                                                        <div className="w-16 sm:w-20 p-1.5 border border-cyan-300 rounded text-right text-xs sm:text-sm bg-white text-cyan-800 font-bold" title="คำนวณจากโมดูล Broms ในหัวข้อ 4">
                                                            {calc.shearCap.toFixed(0)}
                                                        </div>
                                                    ) : (
                                                        <NumInput className="w-16 sm:w-20 p-1.5 border border-slate-300 rounded text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs sm:text-sm shadow-sm print:shadow-none print:border-slate-300" value={pile.allowShear} onChange={handlePileNum('allowShear')} />
                                                    )}
                                                </div>
                                                
                                                <span className="text-[10px] text-center leading-tight pt-0.5">
                                                    {calc.shearFromBroms
                                                        ? <span className="text-cyan-700 font-semibold">คำนวณจาก Broms &darr; ข้อ 4</span>
                                                        : <span className={pile.allowShear > 0 ? 'text-slate-400' : 'text-rose-500 font-semibold'}>
                                                            {pile.allowShear > 0 ? 'กรอกเอง' : 'ยังไม่ได้กำหนด'}
                                                          </span>}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="bg-slate-50 print:bg-transparent p-4 print:p-0 rounded-lg border border-slate-100 print:border-none">
                                        <h4 className="text-sm font-bold text-slate-700 mb-3 border-b border-slate-200 pb-2 print:border-none print:pb-0">3. สมมติฐานการรับแรง (Design Assumption)</h4>
                                        <div className="space-y-2">
                                            <label className="flex items-center space-x-2 text-sm cursor-pointer hover:bg-white p-2 rounded border border-transparent hover:border-slate-200 shadow-sm transition print:shadow-none print:border-none print:p-0">
                                                <input type="radio" name="designMode" value="raft" checked={pile.designMode === 'raft'} onChange={() => setPile(prev => ({...prev, designMode: 'raft'}))} className="accent-indigo-600 w-4 h-4" />
                                                <span className="text-slate-700 font-medium">ฐานรากร่วม ดิน+เสาเข็ม (Piled Raft)</span>
                                            </label>
                                            <label className="flex items-center space-x-2 text-sm cursor-pointer hover:bg-white p-2 rounded border border-transparent hover:border-slate-200 shadow-sm transition print:shadow-none print:border-none print:p-0">
                                                <input type="radio" name="designMode" value="full" checked={pile.designMode === 'full'} onChange={() => setPile(prev => ({...prev, designMode: 'full'}))} className="accent-indigo-600 w-4 h-4" />
                                                <span className="text-slate-700 font-medium">รับแรงทั้งหมด (Full Load - Elastic Center)</span>
                                            </label>
                                        </div>

                                        {pile.designMode === 'raft' && (
                                            <div className="mt-4 pt-3 border-t border-dashed border-indigo-200 space-y-3">
                                                <div className="text-[11px] leading-snug bg-indigo-50 print:bg-transparent border border-indigo-200 text-indigo-900 rounded p-2">
                                                    แบ่งแรงด้วย <strong>ความแข็ง</strong> ไม่ใช่กำลัง จึงต้องกรอก <strong>การทรุดตัว</strong> ของทั้งสองระบบ
                                                    โปรแกรมจะแปลงเป็นค่าความแข็งแล้วแก้สมการความเข้ากันได้ให้เอง
                                                </div>
                                                <div className="grid grid-cols-2 gap-3">
                                                    <LatField label={<span>ดินทรุดเมื่อรับ q<Sub text="allow"/> เต็ม</span>}
                                                        value={raft.sSoil} onChange={handleRaft('sSoil')} unit="มม." />
                                                    <LatField label="เข็มทรุดที่แรงใช้งาน (load test)"
                                                        value={raft.sPile} onChange={handleRaft('sPile')} unit="มม." />
                                                    <LatField label="ขีดจำกัดการทรุดตัว"
                                                        value={raft.sLimit} onChange={handleRaft('sLimit')} unit="มม." />
                                                    <LatField label="ตัวคูณกำลัง กรณีดินไม่ช่วย"
                                                        value={raft.robust} onChange={handleRaft('robust')} />
                                                </div>
                                                <div className="grid grid-cols-2 gap-2 text-[11px] text-center">
                                                    <div className="bg-white print:bg-transparent p-1.5 rounded border border-slate-200">
                                                        k<Sub text="s"/> = <strong>{calc.ks_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })}</strong> กก./ม.³
                                                    </div>
                                                    <div className="bg-white print:bg-transparent p-1.5 rounded border border-slate-200">
                                                        K<Sub text="pile"/> = <strong>{calc.Kp_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })}</strong> กก./ม.
                                                    </div>
                                                </div>
                                                <label className={`flex items-start space-x-2 cursor-pointer p-2 rounded border ${raft.contactOK ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-300'}`}>
                                                    <input type="checkbox" className="w-4 h-4 accent-emerald-600 rounded mt-0.5 shrink-0"
                                                        checked={raft.contactOK}
                                                        onChange={(e) => setRaft(p => Object.assign({}, p, { contactOK: e.target.checked }))} />
                                                    <span className="text-[11px] leading-snug text-slate-700">
                                                        <strong>ยืนยัน</strong> ว่าฐานรากจะสัมผัสดินเดิมตลอดอายุใช้งาน (หล่อบนดินที่เตรียมพื้นดี
                                                        ไม่มีการทรุดตัวของดินใต้ฐานตามหลัง ไม่มีการขุดเปิดฝั่ง Toe ภายหลัง)
                                                        &mdash; ถ้ายืนยันไม่ได้ ต้องใช้โหมด Full Load
                                                    </span>
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* ═══ โมดูลตรวจแรงด้านข้าง (Broms + เกณฑ์ระยะโก่ง) ═══ */}
                        {pile.usePiles && (
                            <div className="mt-6 pt-5 border-t-2 border-dashed border-cyan-200">
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4">
                                    <label className="flex items-center space-x-3 cursor-pointer">
                                        <input type="checkbox" className="w-5 h-5 accent-cyan-600 rounded"
                                            checked={lat.enabled}
                                            onChange={(e) => setLat(prev => Object.assign({}, prev, { enabled: e.target.checked }))} />
                                        <h4 className="text-sm font-bold text-cyan-800 uppercase tracking-wider">4. กำลังรับแรงด้านข้างของเสาเข็ม (Broms)</h4>
                                    </label>
                                    {lat.enabled && (
                                        <label className="flex items-center space-x-2 cursor-pointer mt-2 sm:mt-0 text-xs text-slate-600">
                                            <input type="checkbox" className="w-4 h-4 accent-cyan-600 rounded"
                                                checked={lat.useForCheck}
                                                onChange={(e) => setLat(prev => Object.assign({}, prev, { useForCheck: e.target.checked }))} />
                                            <span>ใช้ค่าที่คำนวณได้แทนช่อง "แรงเฉือน" ด้านบน</span>
                                        </label>
                                    )}
                                </div>

                                {lat.enabled && (
                                    <div className="space-y-4">
                                        <div className="bg-slate-50 print:bg-transparent p-3 rounded-lg border border-slate-100 print:border-none">
                                            <div className="text-[11px] font-bold text-slate-600 mb-2">ดินที่รับแรงด้านข้าง (เฉพาะช่วง {lateral.charLen.toFixed(1)} ม. บนสุด)</div>
                                            <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3">
                                                <LatField label="ชนิดดิน" value={lat.soilType} onChange={handleLat('soilType')}
                                                    opts={[['clay', 'ดินเหนียว'], ['sand', 'ดินทราย']]} />
                                                {lat.soilType === 'clay' ? (
                                                    <LatField label={<span>c<Sub text="u"/> แรงเฉือนไม่ระบายน้ำ</span>} value={lat.cu} onChange={handleLat('cu')} unit="ต./ม.²" />
                                                ) : (
                                                    <LatField label="ความแน่น" value={lat.sandDensity} onChange={handleLat('sandDensity')}
                                                        opts={[['loose', 'หลวม'], ['medium', 'ปานกลาง'], ['dense', 'แน่น']]} />
                                                )}
                                                {lat.soilType === 'sand' && (
                                                    <LatField label={<span>&phi; ของทราย</span>} value={lat.phiLat} onChange={handleLat('phiLat')} unit="°" />
                                                )}
                                                <LatField label="การยึดหัวเข็ม" value={lat.fixity} onChange={handleLat('fixity')}
                                                    opts={[['fixed', 'ยึดแน่นกับฐานราก'], ['free', 'หมุนได้ (ฝังตื้น)']]} />
                                                <LatField label="เกณฑ์ระยะโก่งหัวเข็ม" value={lat.yLimit} onChange={handleLat('yLimit')} unit="มม." />
                                            </div>
                                        </div>

                                        <div className="bg-slate-50 print:bg-transparent p-3 rounded-lg border border-slate-100 print:border-none">
                                            <div className="text-[11px] font-bold text-slate-600 mb-2">หน้าตัดและความปลอดภัย</div>
                                            <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3">
                                                <LatField label="รูปทรงหน้าตัด" value={lat.shape} onChange={handleLat('shape')}
                                                    opts={[['square', 'สี่เหลี่ยมตัน'], ['circle', 'กลม / กลวง']]} />
                                                <LatField label="ขนาด D" value={lat.D} onChange={handleLat('D')} unit="ม." />
                                                {lat.shape === 'circle' && <LatField label="รูใน d (0 = ตัน)" value={lat.di} onChange={handleLat('di')} unit="ม." />}
                                                <LatField label="ความยาวเข็ม L" value={lat.Lpile} onChange={handleLat('Lpile')} unit="ม." />
                                                <LatField label={<span>f&apos;<Sub text="c"/> ของเข็ม</span>} value={lat.fcPile} onChange={handleLat('fcPile')} unit="ksc" />
                                                <LatField label={<span>f<Sub text="pe"/> แรงอัดคงค้าง</span>} value={lat.fpe} onChange={handleLat('fpe')} unit="ksc" />
                                                <LatField label="ตัวคูณ EI แตกร้าว" value={lat.eiFactor} onChange={handleLat('eiFactor')} />
                                                <LatField label="EI ที่ใช้ตรวจแตกร้าว" value={lat.crackEI}
                                                    onChange={(e) => { const v = e.target.value; setLat(prev => Object.assign({}, prev, { crackEI: v })); }}
                                                    opts={[['gross', 'หน้าตัดเต็ม (ปลอดภัย)'], ['cracked', 'แตกร้าว (แบบเดิม)']]} />
                                                <LatField label={<span>M<Sub text="u"/> เป็นกี่เท่า M<Sub text="cr"/><Ref id="J5"/></span>} value={lat.muFactor} onChange={handleLat('muFactor')} />
                                                <LatField label="F.S. ต่อ Broms" value={lat.fsBroms} onChange={handleLat('fsBroms')} />
                                                <LatField label="p-multiplier (ผลกลุ่ม)" value={lat.pMult} onChange={handleLat('pMult')} />
                                            </div>
                                        </div>

                                        <div className={`p-3 rounded-lg border-2 ${lateral.gov.key === 'defl' ? 'bg-cyan-50 border-cyan-300' : lateral.gov.key === 'crack' ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-300'} print:bg-transparent`}>
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <div className="text-sm">
                                                    <span className="text-slate-600">กำลังรับแรงด้านข้างที่ใช้ได้ต่อเข็ม 1 ต้น:</span>{' '}
                                                    <strong className="text-lg text-slate-800">{lateral.H_allow_kg.toFixed(0)} กก.</strong>
                                                    <span className="text-slate-500 text-xs"> ({(lateral.H_allow_kg / 1000).toFixed(2)} ตัน)</span>
                                                </div>
                                                <div className="text-xs text-slate-600">คุมโดย: <strong>{lateral.gov.label}</strong></div>
                                            </div>
                                            {!lateral.longOK && (
                                                <div className="mt-2 text-[11px] bg-rose-50 border border-rose-200 text-rose-700 rounded p-2">
                                                    <strong>คำเตือน:</strong> เข็มไม่เข้าเกณฑ์ "เข็มยาว" ({lateral.longCrit}) สมการ Broms ที่ใช้เป็นของเข็มยาว
                                                    เข็มสั้นจะวิบัติแบบหมุนทั้งต้นและรับได้น้อยกว่านี้ ต้องใช้สมการเข็มสั้นแทน
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            );

            const TabDashboard = () => {
                const scale = Math.min(300 / calc.B, 250 / (geom.H + geom.T1), 120);
                const scaleX = scale; 
                const scaleY = scale;    
                const x0 = (600 - (calc.B * scaleX)) / 2;   
                const y0 = 320; 

                const svgH = geom.H * scaleY;
                const svgT1 = geom.T1 * scaleY;
                const svgC = geom.C * scaleX;
                const svgD = geom.D * scaleX;
                const svgG = geom.G * scaleX;
                const svgF = geom.F * scaleX;
                const svgB = calc.B * scaleX;

                const p1 = `${x0},${y0}`; 
                const p2 = `${x0 + svgB},${y0}`; 
                const p3 = `${x0 + svgB},${y0 - svgT1}`; 
                const p4 = `${x0 + svgC + svgD},${y0 - svgT1}`; 
                const p5 = `${x0 + svgC + svgG},${y0 - svgT1 - svgH}`; 
                const p6 = `${x0 + svgC},${y0 - svgT1 - svgH}`; 
                const p7 = `${x0 + svgC},${y0 - svgT1}`; 
                const p8 = `${x0},${y0 - svgT1}`; 
                const wallPolygon = `${p1} ${p2} ${p3} ${p4} ${p5} ${p6} ${p7} ${p8}`;

                /* ═══ สลับผลสรุปเป็นของเสาเข็มเมื่อเปิดใช้ระบบฐานรากเสาเข็ม ═══ */
                const pileMode = pile.usePiles && calc.N_piles > 0 && calc.pile_results.length > 0;
                const comps    = pileMode ? calc.pile_results.map(p => p.p_comp) : [0];
                const maxComp  = Math.max.apply(null, comps.concat([0]));
                const maxTen   = pileMode ? Math.abs(Math.min.apply(null, calc.pile_results.map(p => p.p_ten).concat([0]))) : 0;
                                const worstCompRow = pileMode ? (calc.pile_results[comps.indexOf(maxComp)] || {}).id || '-' : '-';
                const maxCompN = pileMode ? Math.max.apply(null, calc.pile_results.map(p => p.n_comp).concat([0])) : 0;
                const maxTenN  = pileMode ? Math.abs(Math.min.apply(null, calc.pile_results.map(p => p.n_ten).concat([0]))) : 0;
                const rComp  = checkResult(maxComp, maxCompN, pile.allowComp, pile.allowComp * calc.robustF, calc.raftMode);
                const rTen   = checkResult(maxTen,  maxTenN,  pile.allowTen,  pile.allowTen  * calc.robustF, calc.raftMode);
                const rShear = checkResult(calc.V_shear_pile, calc.V_shear_pile_n,
                                           calc.shearCap, calc.shearCap * calc.robustF, calc.raftMode);
                const e_p      = (pileMode && calc.govPile) ? (calc.x_cg_pile - calc.govPile.X_bar) : 0;
                const minComp  = Math.min.apply(null, comps);
                const spreadNote = pileMode
                    ? (maxComp > 0 && minComp > 0
                        ? 'แรงต่างกันระหว่างแถว ' + (maxComp / minComp).toFixed(1) + ' เท่า'
                        : 'มีแถวที่รับแรงถอน')
                    : '';

                /* ค่าเยื้องศูนย์ที่วิกฤตที่สุดในบรรดากรณีบรรทุก เพื่อให้ตัวเลขกับป้ายสอดคล้องกัน */
                const eMax = Math.max.apply(null, calc.cases.map(c => Math.abs(c.e)));
                const eGov = calc.cases.filter(c => Math.abs(c.e) === eMax)[0] || calc.govQ;

                const soilCards = (muted) => (
                    <div className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-3 sm:gap-6 print:gap-4">
                        <StatCard muted={muted} label="Overturning (F.S.)" value={fmt(calc.FS_ot)}
                            cond={calc.okOT}
                            tTrue={`\u2265 ${fsOtReq.toFixed(2)} ผ่าน`} tFalse={`\u003C ${fsOtReq.toFixed(2)} ไม่ผ่าน`}
                            note={'กรณีวิกฤต ' + calc.govOT.label} />
                        <StatCard muted={muted} label="Sliding (F.S.)" value={fmt(calc.FS_slide)}
                            cond={calc.okSlide}
                            tTrue={`\u2265 ${fsSlideReq.toFixed(2)} ผ่าน`} tFalse={`\u003C ${fsSlideReq.toFixed(2)} ไม่ผ่าน`}
                            note={'กรณีวิกฤต ' + calc.govSL.label} />
                        <StatCard muted={muted} label="เยื้องศูนย์ |e| สูงสุด (ม.)" value={eMax.toFixed(3)}
                            cond={calc.okEcc}
                            tTrue={`\u2264 B/6 (${calc.B6.toFixed(2)} ม.)`} tFalse={`\u003E B/6 (${calc.B6.toFixed(2)} ม.)`}
                            note={`กรณี ${eGov.label} \u00B7 ${eGov.mode === 'triangle' ? 'กระจายแบบสามเหลี่ยม' : eGov.mode === 'outside' ? 'แรงลัพธ์นอกฐาน' : 'กระจายเต็มหน้าฐาน'}`} />
                        <StatCard muted={muted} label={<span>q<Sub text="max"/> (กก./ม.&sup2;)</span>} value={fmt(calc.q_max, 0)}
                            cond={calc.okBear}
                            tTrue={"\u2264 q_allow ผ่าน"} tFalse={!calc.okBearQ ? "\u003E q_allow ไม่ผ่าน" : "แรงเอียง ไม่ผ่าน"}
                            note={calc.inclOn
                                ? "q\u2032 " + fmt(calc.govIncl.q_eff, 0) + ' / i\u00B7q_allow ' + fmt(calc.govIncl.q_lim, 0) + ' (' + calc.govIncl.label + ')'
                                : 'กรณีวิกฤต ' + calc.govQ.label + ' \u00B7 ที่ ' + (calc.peakAt === 'toe' ? 'Toe' : 'Heel')} />
                    </div>
                );

                /* [C2][C3] แผนภาพหน่วยแรงใต้ฐาน รองรับทั้งสี่เหลี่ยมคางหมูและสามเหลี่ยม */
                const q_peak = Number.isFinite(calc.q_max) ? calc.q_max : 0;
                const q_scale = 80 / Math.max(q_peak, 1);
                const q_at_toe  = calc.peakAt === 'toe'  ? q_peak : calc.q_min;
                const q_at_heel = calc.peakAt === 'heel' ? q_peak : calc.q_min;
                const h_toe  = q_at_toe  * q_scale;
                const h_heel = q_at_heel * q_scale;
                const svgBeff = calc.B_eff * scaleX;
                const qPoly = calc.bearingMode === 'triangle'
                    ? (calc.peakAt === 'toe'
                        ? `${x0},${y0} ${x0 + svgBeff},${y0} ${x0},${y0 + h_toe}`
                        : `${x0 + svgB - svgBeff},${y0} ${x0 + svgB},${y0} ${x0 + svgB},${y0 + h_heel}`)
                    : `${x0},${y0} ${x0 + svgB},${y0} ${x0 + svgB},${y0 + h_heel} ${x0},${y0 + h_toe}`;

                const x_v = x0 + (calc.X_bar * scaleX);
                const y_bar_P = calc.sumP > 0 ? calc.MO / calc.sumP : 0; 
                const y_p = y0 - (y_bar_P * scaleY);

                const planScale = Math.min(300 / calc.B, 120);
                const planW = calc.B * planScale;
                const planH = pile.spacingL * planScale;
                const planX0 = (600 - planW) / 2;
                const planY0 = 60 + (pileRows.length * 25);

                /* ═══ ผลรวมผ่าน/ไม่ผ่าน: รวมทุกเงื่อนไขที่ควบคุมการออกแบบในโหมดปัจจุบัน ═══ */
                const checks = pileMode
                    ? [['แรงกดเสาเข็ม', calc.okPileComp], ['แรงถอนเสาเข็ม', calc.okPileTen],
                       ['แรงเฉือนเสาเข็ม', calc.okPileShear], ['การจัดวางแถวเสาเข็ม', calc.pileGeomOK]]
                        .concat(calc.raftMode ? [
                            ['ยืนยันฐานสัมผัสดิน (Piled Raft)', calc.okRaftContact],
                            ['แก้สมการ Piled Raft', calc.okRaftSolve],
                            ['การทรุดตัว \u2264 ' + raft.sLimit + ' มม.', calc.okRaftSettle],
                            ['หน่วยแรงดินใต้ฐาน (Piled Raft)', calc.okRaftQ]] : [])
                    : [['พลิกคว่ำ', calc.okOT], ['ลื่นไถล', calc.okSlide],
                       ['แรงแบกทาน', calc.okBear], ['เยื้องศูนย์ (Middle third)', calc.okEcc]];
                const failed = checks.filter(c => !c[1]).map(c => c[0]);
                const allOK = failed.length === 0;

                return (
                    <div className="space-y-6 animate-[fadeIn_0.3s_ease-in-out] print:break-before-page">
                        <h3 className="hidden print:block font-bold text-lg text-slate-800 mb-4 uppercase">สรุปผลและไดอะแกรม (Dashboard & Diagrams)</h3>

                        <div className={`rounded-xl border-2 p-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 print:break-inside-avoid ${allOK ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'}`}>
                            <div className="text-lg font-bold whitespace-nowrap">
                                {allOK ? '\u2714 ผ่านทุกเงื่อนไข' : '\u2716 ไม่ผ่าน ' + failed.length + ' จาก ' + checks.length + ' เงื่อนไข'}
                            </div>
                            <div className="text-sm leading-snug">
                                {allOK
                                    ? 'ตรวจแล้ว ' + checks.length + ' เงื่อนไข: ' + checks.map(c => c[0]).join(', ')
                                    : 'ไม่ผ่าน: ' + failed.join(', ')}
                                {pileMode && <span className="block text-xs opacity-75">ระบบเสาเข็ม {pile.designMode === 'full' ? 'Full Load' : 'Piled Raft'} &middot; ผลดินเดิมด้านล่าง{pile.designMode === 'full' ? 'เป็นค่าอ้างอิง ไม่นับในผลรวม' : 'แสดงประกอบ'}</span>}
                            </div>
                        </div>
                        {IssueList(inputIssues, 'ค่าที่กรอกผิดปกติ ' + inputIssues.length + ' รายการ (ผลด้านล่างอาจไม่ถูกต้อง)')}
                        
                        {pileMode ? (
                            <div className="space-y-6">
                                {/* ═══ ผลหลัก: ระบบเสาเข็ม ═══ */}
                                <div>
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 gap-1">
                                        <h4 className="text-sm font-bold text-indigo-800 uppercase tracking-wider flex items-center">
                                            <span className="w-2 h-5 bg-indigo-600 rounded-sm mr-2"></span>
                                            ผลตรวจสอบหลัก &mdash; ระบบฐานรากเสาเข็ม
                                        </h4>
                                        <span className="text-xs text-slate-500">
                                            {pile.designMode === 'full' ? 'Full Load' : 'Piled Raft'} &middot; {calc.N_piles} แถว &middot; ช่วง {pile.spacingL} ม.
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-3 sm:gap-6 print:gap-4">
                                        <StatCard label="แรงกดสูงสุด / ต้น" value={maxComp.toFixed(0)} unit="กก."
                                            cond={rComp.ok} tTrue={rComp.text} tFalse={rComp.text}
                                            note={calc.raftMode
                                                ? `ทนทาน ${maxCompN.toFixed(0)} กก. \u00B7 พิกัด ${(pile.allowComp * calc.robustF).toFixed(0)}`
                                                : `ใช้กำลัง ${pile.allowComp > 0 ? (100 * maxComp / pile.allowComp).toFixed(0) : '-'}% \u00B7 แถวที่ ${worstCompRow}`} />
                                        <StatCard label="แรงถอนสูงสุด / ต้น" value={maxTen.toFixed(0)} unit="กก."
                                            cond={rTen.ok}
                                            tTrue={maxTen < 1 && maxTenN < 1 ? 'ไม่มีแรงถอน' : rTen.text}
                                            tFalse={rTen.text}
                                            note={maxTen < 1 && maxTenN < 1 ? 'เข็มรับแรงกดทุกแถว'
                                                : (calc.raftMode ? `ทนทาน ${maxTenN.toFixed(0)} กก. \u00B7 ต้องออกแบบเหล็กเดือย` : 'ต้องออกแบบเหล็กเดือยที่หัวเข็ม')} />
                                        <StatCard label="แรงเฉือน / ต้น" value={calc.V_shear_pile.toFixed(0)} unit="กก."
                                            cond={rShear.ok} tTrue={rShear.text} tFalse={rShear.text}
                                            note={(calc.raftMode && calc.fricGov && calc.fricGov.H_fric_use > 0
                                                    ? 'เสียดทานก้นฐานช่วย ' + (100 * calc.fricGov.H_fric_use / Math.max(1, calc.fricGov.P_grp)).toFixed(0) + '% \u00B7 ทนทาน ' + calc.V_shear_pile_n.toFixed(0) + ' กก.'
                                                    : (calc.shearFromBroms ? 'กำลังจาก Broms ' + calc.shearCap.toFixed(0) + ' กก.' : 'กำลังจากค่าที่กรอกเอง'))} />
                                        <StatCard label={<span>เยื้องศูนย์จาก CG เข็ม (e<Sub text="p"/>)</span>}
                                            value={e_p >= 0 ? e_p.toFixed(3) : e_p.toFixed(3)} unit="ม."
                                            cond={null}
                                            tTrue={Math.abs(e_p) < 0.005 ? 'แรงลัพธ์ตรง CG' : (e_p > 0 ? 'เยื้องไปทาง Toe' : 'เยื้องไปทาง Heel')}
                                            note={spreadNote} />
                                    </div>
                                </div>

                                {/* ═══ ผลของดินเดิม: อ้างอิงหรือร่วมตรวจ แล้วแต่โหมด ═══ */}
                                <div>
                                    <h4 className={`text-sm font-bold uppercase tracking-wider mb-3 flex items-center ${pile.designMode === 'full' ? 'text-slate-500' : 'text-amber-700'}`}>
                                        <span className={`w-2 h-5 rounded-sm mr-2 ${pile.designMode === 'full' ? 'bg-slate-400' : 'bg-amber-500'}`}></span>
                                        {pile.designMode === 'full'
                                            ? 'อ้างอิงเท่านั้น \u2014 กรณีสมมติว่าวางบนดินเดิม'
                                            : 'ตรวจสอบร่วม \u2014 ส่วนที่ดินเดิมรับ'}
                                    </h4>
                                    {soilCards(pile.designMode === 'full')}
                                    <div className={`mt-3 p-3 rounded-lg border text-xs leading-relaxed print:break-inside-avoid ${pile.designMode === 'full' ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                                        {pile.designMode === 'full'
                                            ? <span>เมื่อเสาเข็มรับแรงทั้งหมด F.S. พลิกคว่ำ/ลื่นไถล และ q<Sub text="max"/> ข้างบน <strong>ไม่ใช่กลไกวิบัติที่ควบคุมการออกแบบ</strong> กำแพงบนเสาเข็มต้านการพลิกคว่ำด้วยคู่แรงกด-แรงถอนในเข็ม และต้านการลื่นไถลด้วยแรงด้านข้างของเข็ม ตัวเลขชุดนี้แสดงไว้เพื่อเปรียบเทียบเท่านั้น</span>
                                            : <span><strong>โหมด Piled Raft:</strong> ดินใต้ฐานรับแรงร่วมกับเสาเข็ม {calc.raftS ? (100 * calc.raftS.share).toFixed(0) + '%' : '-'} โดยแบ่งตามความแข็ง ค่า q<Sub text="max"/> ในการ์ดชุดนี้เป็นวิธีคลาสสิกที่ไม่คิดเสาเข็ม ค่าที่ใช้จริงดูในแท็บ "แรงเสาเข็ม"</span>}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            soilCards(false)
                        )}

                        <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-6 print:gap-4 print:mt-4">
                            <div className="bg-white p-3 sm:p-6 min-w-0 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-start overflow-visible print:break-inside-avoid">
                                <h4 className="text-lg font-bold text-slate-700 mb-6 w-full text-center border-b pb-2">ไดอะแกรมรูปด้าน (Elevation)</h4>
                                <div className="overflow-x-auto w-full max-w-full print:overflow-visible"><svg viewBox="0 0 650 450" className="w-full min-w-[460px] print:min-w-0 max-w-lg h-auto drop-shadow-sm mx-auto">
                                    <defs>
                                        <pattern id="diagonalHatch" patternUnits="userSpaceOnUse" width="8" height="8">
                                            <path d="M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4" stroke="#fb7185" strokeWidth="1" />
                                        </pattern>
                                        <pattern id="tensionHatch" patternUnits="userSpaceOnUse" width="8" height="8">
                                            <path d="M-2,2 l4,-4 M0,8 l8,-8 M6,10 l4,-4" stroke="#c084fc" strokeWidth="1" />
                                        </pattern>
                                    </defs>

                                    <line x1="20" y1={y0 - svgH - svgT1} x2="630" y2={y0 - svgH - svgT1} stroke="#94a3b8" strokeWidth="2" strokeDasharray="5,5" />
                                    <text x="610" y={y0 - svgH - svgT1 - 8} fill="#64748b" fontSize="13" textAnchor="end">ระดับดิน</text>

                                    <polygon points={wallPolygon} fill="#e2e8f0" stroke="#64748b" strokeWidth="2" strokeLinejoin="round" />

                                    <line x1={x0} y1={y0} x2={x0 + svgB} y2={y0} stroke="#475569" strokeWidth="2" />
                                    
                                    {!pile.usePiles && calc.bearingValid && (
                                        <g>
                                            <polygon points={qPoly}
                                                fill={calc.bearingMode === 'triangle' ? "url(#tensionHatch)" : "url(#diagonalHatch)"}
                                                stroke={calc.bearingMode === 'triangle' ? "#a855f7" : "#e11d48"} strokeWidth="1.5" />
                                            <text x={x0 - 8} y={y0 + h_toe + 15} fill="#be123c" fontSize="14" fontWeight="bold" textAnchor="end">
                                                q(Toe) = {q_at_toe.toFixed(0)}
                                            </text>
                                            <text x={x0 + svgB + 8} y={y0 + h_heel + 15} fill="#be123c" fontSize="14" fontWeight="bold" textAnchor="start">
                                                q(Heel) = {q_at_heel.toFixed(0)}
                                            </text>
                                            {calc.bearingMode === 'triangle' && (
                                                <g>
                                                    <line
                                                        x1={calc.peakAt === 'toe' ? x0 : x0 + svgB - svgBeff}
                                                        y1={y0 + 96}
                                                        x2={calc.peakAt === 'toe' ? x0 + svgBeff : x0 + svgB}
                                                        y2={y0 + 96}
                                                        stroke="#7e22ce" strokeWidth="2" />
                                                    <text
                                                        x={calc.peakAt === 'toe' ? x0 + svgBeff / 2 : x0 + svgB - svgBeff / 2}
                                                        y={y0 + 112} fill="#7e22ce" fontSize="12" fontWeight="bold" textAnchor="middle">
                                                        B_eff = {calc.B_eff.toFixed(2)} m (หน้าฐานเปิดบางส่วน)
                                                    </text>
                                                </g>
                                            )}
                                        </g>
                                    )}
                                    {!pile.usePiles && !calc.bearingValid && (
                                        <text x={x0 + svgB / 2} y={y0 + 45} fill="#be123c" fontSize="15" fontWeight="bold" textAnchor="middle">
                                            แรงลัพธ์ตกนอกหน้าฐานราก
                                        </text>
                                    )}

                                    {pile.usePiles && pileRows.map((x, i) => (
                                        <g key={i}>
                                            <rect x={x0 + x * scaleX - 10} y={y0} width="20" height="60" fill="#cbd5e1" stroke="#475569" strokeWidth="2" />
                                            <path d={`M ${x0 + x * scaleX - 10} ${y0 + 60} L ${x0 + x * scaleX} ${y0 + 80} L ${x0 + x * scaleX + 10} ${y0 + 60} Z`} fill="#cbd5e1" stroke="#475569" strokeWidth="2" />
                                        </g>
                                    ))}

                                    <line x1={x_v} y1={y0 - svgH - svgT1 - 60} x2={x_v} y2={y0 - 35} stroke="#10b981" strokeWidth="4" strokeDasharray="6,4" />
                                    <polygon points={`${x_v - 8},${y0 - 36} ${x_v + 8},${y0 - 36} ${x_v},${y0 - 20}`} fill="#10b981" />
                                    <circle cx={x_v} cy={y0} r="4" fill="#10b981" />
                                    <text x={x_v + 12} y={y0 - svgH - svgT1 - 45} fill="#047857" fontSize="16" fontWeight="bold">
                                        &#931;V<tspan fontSize="11"> สุทธิ {calc.govQ.label}</tspan> = {calc.govQ.V.toFixed(0)} kg
                                    </text>
                                    <text x={x_v + 12} y={y0 - svgH - svgT1 - 25} fill="#047857" fontSize="14">
                                        (X&#772; = {calc.X_bar.toFixed(2)}m)
                                    </text>

                                    <line x1={x0 + svgB + 100} y1={y_p} x2={x0 + svgB + 15} y2={y_p} stroke="#0ea5e9" strokeWidth="4" />
                                    <polygon points={`${x0 + svgB + 16},${y_p - 8} ${x0 + svgB + 16},${y_p + 8} ${x0 + svgB},${y_p}`} fill="#0ea5e9" />
                                    <text x={x0 + svgB + 55} y={y_p - 12} fill="#0369a1" fontSize="16" fontWeight="bold" textAnchor="middle">
                                        &#931;P = {calc.sumP.toFixed(0)} kg
                                    </text>
                                    <text x={x0 + svgB + 55} y={y_p + 20} fill="#0369a1" fontSize="14" textAnchor="middle">
                                        (y&#772; = {y_bar_P.toFixed(2)}m)
                                    </text>

                                    <line x1={x_v} y1={y0} x2={x_v} y2={y0 + 105} stroke="#10b981" strokeWidth="1" strokeDasharray="3,3" opacity="0.6" />
                                </svg></div>
                            </div>

                            {pile.usePiles ? (
                                <div className="bg-white p-3 sm:p-6 min-w-0 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-start overflow-visible print:break-inside-avoid">
                                    <h4 className="text-lg font-bold text-slate-700 mb-6 w-full text-center border-b pb-2">แปลนฐานราก (Plan View)</h4>
                                    <div className="overflow-x-auto w-full max-w-full print:overflow-visible"><svg viewBox="0 0 600 450" className="w-full min-w-[420px] print:min-w-0 max-w-sm h-auto drop-shadow-sm mx-auto mt-4">
                                        <defs>
                                            <marker id="arrow-dim" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                                                <polygon points="0 0, 6 3, 0 6" fill="#64748b" />
                                            </marker>
                                        </defs>

                                        <rect x={planX0} y={planY0} width={planW} height={planH} fill="#f1f5f9" stroke="#475569" strokeWidth="2" rx="4" />
                                        
                                        <line x1={planX0 + geom.C * planScale} y1={planY0} x2={planX0 + geom.C * planScale} y2={planY0 + planH} stroke="#94a3b8" strokeWidth="2" strokeDasharray="4,4" />
                                        <line x1={planX0 + (geom.C + geom.D) * planScale} y1={planY0} x2={planX0 + (geom.C + geom.D) * planScale} y2={planY0 + planH} stroke="#94a3b8" strokeWidth="2" strokeDasharray="4,4" />

                                        {pileRows.map((x, i) => {
                                            const lineY = planY0 - 20 - (i * 25); 
                                            return (
                                                <g key={i}>
                                                    <circle cx={planX0 + x * planScale} cy={planY0 + planH / 2} r="12" fill="#818cf8" stroke="#1e3a8a" strokeWidth="2" />
                                                    <text x={planX0 + x * planScale} y={planY0 + planH / 2 - 20} fill="#1e3a8a" fontSize="12" fontWeight="bold" textAnchor="middle">Row {i+1}</text>
                                                    
                                                    <line x1={planX0} y1={lineY} x2={planX0 + x * planScale} y2={lineY} stroke="#64748b" strokeWidth="1" markerStart="url(#arrow-dim)" markerEnd="url(#arrow-dim)" />
                                                    <text x={planX0 + (x * planScale) / 2} y={lineY - 5} fill="#475569" fontSize="12" textAnchor="middle">x{i+1}={x}</text>
                                                    
                                                    <line x1={planX0 + x * planScale} y1={lineY} x2={planX0 + x * planScale} y2={planY0 + planH / 2} stroke="#64748b" strokeWidth="1" strokeDasharray="3,3" />
                                                </g>
                                            );
                                        })}
                                        
                                        {pileRows.length > 0 && <line x1={planX0} y1={planY0 - 20 - ((pileRows.length - 1) * 25)} x2={planX0} y2={planY0} stroke="#64748b" strokeWidth="1" strokeDasharray="3,3" />}

                                        <line x1={planX0 - 20} y1={planY0} x2={planX0 - 20} y2={planY0 + planH} stroke="#64748b" strokeWidth="1" markerStart="url(#arrow-dim)" markerEnd="url(#arrow-dim)" />
                                        <line x1={planX0 - 30} y1={planY0} x2={planX0 - 10} y2={planY0} stroke="#64748b" strokeWidth="1" />
                                        <line x1={planX0 - 30} y1={planY0 + planH} x2={planX0 - 10} y2={planY0 + planH} stroke="#64748b" strokeWidth="1" />
                                        <text x={planX0 - 35} y={planY0 + planH / 2} fill="#475569" fontSize="14" textAnchor="middle" transform={`rotate(-90, ${planX0 - 35}, ${planY0 + planH / 2})`}>S_L = {pile.spacingL} m</text>

                                        <line x1={planX0} y1={planY0 + planH + 20} x2={planX0 + planW} y2={planY0 + planH + 20} stroke="#64748b" strokeWidth="1" markerStart="url(#arrow-dim)" markerEnd="url(#arrow-dim)" />
                                        <line x1={planX0} y1={planY0 + planH + 10} x2={planX0} y2={planY0 + planH + 30} stroke="#64748b" strokeWidth="1" />
                                        <line x1={planX0 + planW} y1={planY0 + planH + 10} x2={planX0 + planW} y2={planY0 + planH + 30} stroke="#64748b" strokeWidth="1" />
                                        <text x={planX0 + planW / 2} y={planY0 + planH + 40} fill="#475569" fontSize="14" textAnchor="middle">B = {calc.B.toFixed(2)} m</text>
                                    </svg></div>
                                </div>
                            ) : (
                                <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 flex flex-col items-center justify-center text-slate-400 print:hidden">
                                    <svg className="w-16 h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 002-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
                                    <p>เปิดใช้ "ระบบฐานรากเสาเข็ม" เพื่อแสดงแปลนที่นี่</p>
                                </div>
                            )}
                        </div>
                    </div>
                );
            };

            const TabDriving = () => {
                const scaleY = 280 / calc.H_tot; 
                const maxP = calc.p1 + calc.p2 + calc.p3 + calc.p4;
                const scaleX = maxP > 0 ? 250 / maxP : 1;
                
                const w1 = calc.p1 * scaleX;
                const w2 = calc.p2 * scaleX;
                const w3 = calc.p3 * scaleX;
                const w4 = calc.p4 * scaleX;

                const total_w = w1 + w2 + w3 + w4;
                const drawing_width = 40 + total_w + 150; 
                const x0 = (800 - drawing_width) / 2 + 40; 
                const y0 = 85; 

                const svgH = calc.H_tot * scaleY;
                const svgD2 = calc.h_dry * scaleY;
                const svgD3_T1 = calc.h_w * scaleY;

                const y_WT = y0 + svgD2;
                const y_Base = y0 + svgH;

                const max_x = x0 + w1 + w2 + w3 + w4;
                const arrow_x = max_x + 20;
                const dim_x = arrow_x + 50; 

                let y_P1 = y0 + svgH / 2;
                let y_P2Tri = y0 + svgD2 * 2 / 3;
                let y_P2Rect = y_WT + svgD3_T1 / 2;
                
                if (Math.abs(y_P1 - y_P2Tri) < 24) {
                    if (y_P1 > y_P2Tri) {
                        y_P1 += 12;
                        y_P2Tri -= 12;
                    } else {
                        y_P1 -= 12;
                        y_P2Tri += 12;
                    }
                }

                const y_center_P3P4 = y_WT + svgD3_T1 * 2 / 3;
                let y_P3 = y_center_P3P4 - 14;
                let y_P4 = y_center_P3P4 + 14;

                if (Math.abs(y_P2Rect - y_P3) < 24) {
                    if (y_P2Rect < y_P3) {
                        y_P2Rect -= 12;
                        y_P3 += 12;
                        y_P4 += 12; 
                    } else {
                        y_P2Rect += 12;
                        y_P3 -= 12;
                    }
                }
                
                if (Math.abs(y_P1 - y_P2Rect) < 24) {
                    if (y_P1 < y_P2Rect) { y_P1 -= 12; y_P2Rect += 12; }
                    else { y_P1 += 12; y_P2Rect -= 12; }
                }

                return (
                <div className="bg-white p-6 print:p-3 rounded-xl border border-slate-200 shadow-sm space-y-6 print:space-y-2 animate-[fadeIn_0.3s_ease-in-out]">
                    <h3 className="font-bold text-lg print:text-base text-slate-700 border-b pb-2 print:pb-1">แรงผลักด้านข้าง (Driving Forces)</h3>
                    
                    <div className="bg-sky-50 print:bg-white text-sky-800 print:text-slate-800 p-4 print:p-2 rounded-lg text-sm print:text-xs font-medium grid grid-cols-2 md:grid-cols-5 print:grid-cols-5 gap-y-3 print:gap-y-1 gap-x-4 border border-sky-100 print:border-slate-300 shadow-sm">
                        <div>K<Sub text="a"/> = {calc.Ka.toFixed(3)}</div>
                        <div>Surcharge = {surcharge} กก./ม.&sup2;</div>
                        <div>&gamma;<Sub text="c"/> = {soil.gamma_c} กก./ม.&sup3;</div>
                        <div>&gamma;<Sub text="sat"/> = {soil.gamma_sat} กก./ม.&sup3;</div>
                        <div>&gamma;<Sub text="w"/> = {calc.gamma_w} กก./ม.&sup3;</div>
                        <div>&gamma;<Sub text="sub"/> = {calc.gamma_sub} กก./ม.&sup3;</div>
                        <div>h<Sub text="dry"/> (ชั้นแห้ง) = {calc.h_dry.toFixed(2)} ม.</div>
                        <div>h<Sub text="w"/> (ชั้นจมน้ำ) = {calc.h_w.toFixed(2)} ม.</div>
                        <div>T<Sub text="1"/> (ฐานราก) = {geom.T1.toFixed(2)} ม.</div>
                        <div>H + T<Sub text="1"/> = {calc.H_tot.toFixed(2)} ม.</div>
                    </div>

                    <div className="flex flex-col gap-6 print:gap-2 mt-6 print:mt-2">
                        <div className="w-full min-w-0 flex flex-col items-center justify-start border border-slate-200 p-3 sm:p-6 print:p-0 rounded-xl print:border-none">
                            <h4 className="text-base print:text-sm font-semibold text-slate-700 mb-6 print:mb-2 w-full text-center border-b pb-2 print:pb-1">แผนภาพแรงผลักด้านข้างและทิศทางของแรง</h4>
                            <div className="overflow-x-auto w-full max-w-full print:overflow-visible"><svg viewBox="0 0 800 450" className="w-full min-w-[600px] print:min-w-0 max-w-4xl print:max-w-xl h-auto mx-auto block">
                                <defs>
                                    <marker id="arrow-force" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto">
                                        <polygon points="0 0, 8 4, 0 8" fill="#dc2626" />
                                    </marker>
                                    <marker id="arrow-dim-y" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
                                        <polygon points="0 0, 6 3, 0 6" fill="#64748b" />
                                    </marker>
                                </defs>

                                <line x1="20" y1={y0} x2={dim_x + 20} y2={y0} stroke="#94a3b8" strokeWidth="2" strokeDasharray="5,5" />
                                <text x={dim_x + 25} y={y0-8} fill="#64748b" fontSize="14" fontWeight="bold">ผิวดิน</text>
                                
                                {calc.h_w > 0 && (
                                    <g>
                                        <line x1="20" y1={y_WT} x2={dim_x + 20} y2={y_WT} stroke="#38bdf8" strokeWidth="2" strokeDasharray="5,5" />
                                        <text x={dim_x + 25} y={y_WT+18} fill="#0284c7" fontSize="14" fontWeight="bold">ระดับน้ำ</text>
                                    </g>
                                )}

                                <line x1="20" y1={y_Base} x2={dim_x + 20} y2={y_Base} stroke="#475569" strokeWidth="2" />
                                <text x={dim_x + 25} y={y_Base+4} fill="#475569" fontSize="14" fontWeight="bold">ก้นฐานราก</text>

                                <rect x={x0-40} y={y0} width="40" height={svgH} fill="#cbd5e1" stroke="#475569" strokeWidth="2" />
                                <text x={x0-20} y={y0+svgH/2} fill="#475569" fontSize="13" textAnchor="middle" transform={`rotate(-90, ${x0-20}, ${y0+svgH/2})`}>กำแพงกันดิน (Wall)</text>
                                
                                {showP1 && calc.P1 > 0 && (
                                    <g>
                                        <rect x={x0} y={y0} width={w1} height={svgH} fill="rgba(14, 165, 233, 0.15)" stroke="#0ea5e9" strokeDasharray="4" strokeWidth="1" />
                                        <line x1={arrow_x} y1={y_P1} x2={x0+10} y2={y_P1} stroke="#dc2626" strokeWidth="2" markerEnd="url(#arrow-force)" />
                                        <text x={arrow_x + 10} y={y_P1+4} fill="#b91c1c" fontSize="14" fontWeight="bold">P1</text>
                                    </g>
                                )}
                                
                                {showP2Tri && calc.P2_tri > 0 && (
                                    <g>
                                        <polygon points={`${x0+w1},${y0} ${x0+w1+w2},${y_WT} ${x0+w1},${y_WT}`} fill="rgba(250, 204, 21, 0.4)" stroke="#ca8a04" strokeWidth="1" />
                                        <line x1={arrow_x} y1={y_P2Tri} x2={x0+10} y2={y_P2Tri} stroke="#dc2626" strokeWidth="2" markerEnd="url(#arrow-force)" />
                                        <text x={arrow_x + 10} y={y_P2Tri+4} fill="#b91c1c" fontSize="14" fontWeight="bold">P2a</text>
                                    </g>
                                )}
                                
                                {showP2Rect && calc.P2_rect > 0 && (
                                    <g>
                                        <rect x={x0+w1} y={y_WT} width={w2} height={svgD3_T1} fill="rgba(251, 146, 60, 0.4)" stroke="#ea580c" strokeWidth="1" />
                                        <line x1={arrow_x} y1={y_P2Rect} x2={x0+10} y2={y_P2Rect} stroke="#dc2626" strokeWidth="2" markerEnd="url(#arrow-force)" />
                                        <text x={arrow_x + 10} y={y_P2Rect+4} fill="#b91c1c" fontSize="14" fontWeight="bold">P2b</text>
                                    </g>
                                )}
                                
                                {showP3 && calc.P3 > 0 && (
                                    <g>
                                        <polygon points={`${x0+w1+w2},${y_WT} ${x0+w1+w2+w3},${y_Base} ${x0+w1+w2},${y_Base}`} fill="rgba(96, 165, 250, 0.4)" stroke="#2563eb" strokeWidth="1" />
                                        <line x1={arrow_x} y1={y_P3} x2={x0+10} y2={y_P3} stroke="#dc2626" strokeWidth="2" markerEnd="url(#arrow-force)" />
                                        <text x={arrow_x + 10} y={y_P3+4} fill="#b91c1c" fontSize="14" fontWeight="bold">P3</text>
                                    </g>
                                )}
                                
                                {showP4 && calc.P4 > 0 && (
                                    <g>
                                        <polygon points={`${x0+w1+w2+w3},${y_WT} ${x0+w1+w2+w3+w4},${y_Base} ${x0+w1+w2+w3},${y_Base}`} fill="rgba(30, 58, 138, 0.3)" stroke="#1e3a8a" strokeWidth="1" />
                                        <line x1={arrow_x} y1={y_P4} x2={x0+10} y2={y_P4} stroke="#dc2626" strokeWidth="2" markerEnd="url(#arrow-force)" />
                                        <text x={arrow_x + 10} y={y_P4+4} fill="#b91c1c" fontSize="14" fontWeight="bold">P4</text>
                                    </g>
                                )}

                                <g stroke="#64748b" strokeWidth="1">
                                    <line x1={dim_x - 10} y1={y0} x2={dim_x + 10} y2={y0} />
                                    {calc.h_dry > 0 && calc.h_w > 0 && <line x1={dim_x - 10} y1={y_WT} x2={dim_x + 10} y2={y_WT} />}
                                    <line x1={dim_x - 10} y1={y_Base} x2={dim_x + 10} y2={y_Base} />

                                    {calc.h_dry > 0 && <line x1={dim_x} y1={y0} x2={dim_x} y2={y_WT} markerStart="url(#arrow-dim-y)" markerEnd="url(#arrow-dim-y)" />}
                                    {calc.h_w > 0 && <line x1={dim_x} y1={y_WT} x2={dim_x} y2={y_Base} markerStart="url(#arrow-dim-y)" markerEnd="url(#arrow-dim-y)" />}
                                </g>
                                <g fill="#475569" fontSize="14" textAnchor="start" dominantBaseline="middle" fontFamily="sans-serif">
                                    {calc.h_dry > 0 && <text x={dim_x + 15} y={y0 + svgD2/2}>h_dry (แห้ง)</text>}
                                    {calc.h_w > 0 && <text x={dim_x + 15} y={y_WT + svgD3_T1/2}>h_w (จมน้ำ)</text>}
                                </g>

                                <circle cx={x0-40} cy={y_Base} r="5" fill="#dc2626" />
                                <text x={x0-48} y={y_Base+14} fill="#dc2626" fontSize="12" fontWeight="bold" textAnchor="end">จุดหมุน Toe</text>
                            </svg></div>
                        </div>
                        
                        <div className="w-full space-y-4 print:space-y-1 print:border-none">
                            <h4 className="text-base print:text-sm font-semibold text-slate-700 mb-4 print:mb-1 border-b pb-2 print:pb-1">เลเยอร์ของแรงดัน (Pressure Layers)</h4>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:gap-1.5">
                                <label className="flex items-start space-x-3 p-3 print:p-1.5 bg-white border border-slate-100 hover:border-sky-300 rounded-lg cursor-pointer transition shadow-sm print:shadow-none">
                                    <input type="checkbox" className="mt-1 w-5 h-5 accent-sky-500 no-print" checked={showP1} onChange={e => setShowP1(e.target.checked)} />
                                    <div>
                                        <div className="font-bold print:text-xs text-sky-600">P1: Surcharge</div>
                                        <div className="text-xs print:text-[10px] print:leading-tight text-slate-500 mt-1 print:mt-0">น้ำหนักกดทับด้านบน (สม่ำเสมอ) จึงเป็น <strong className="text-sky-700">สี่เหลี่ยมผืนผ้า</strong> ตลอดความลึก แขนโมเมนต์ตกกึ่งกลางความสูงทั้งหมด</div>
                                    </div>
                                </label>

                                <label className={`flex items-start space-x-3 p-3 print:p-1.5 bg-white border border-slate-100 rounded-lg cursor-pointer transition shadow-sm print:shadow-none ${calc.h_dry === 0 ? 'opacity-40 grayscale bg-slate-50 cursor-not-allowed' : 'hover:border-amber-300'}`}>
                                    <input type="checkbox" className="mt-1 w-5 h-5 accent-amber-500 no-print" checked={showP2Tri} onChange={e => setShowP2Tri(e.target.checked)} disabled={calc.h_dry === 0} />
                                    <div>
                                        <div className="font-bold print:text-xs text-amber-600">P2a: ดินแห้ง (ส่วนสามเหลี่ยม)</div>
                                        <div className="text-xs print:text-[10px] print:leading-tight text-slate-500 mt-1 print:mt-0">น้ำหนักดินเพิ่มตามความลึกถึงระดับน้ำ กราฟเป็น <strong className="text-amber-700">สามเหลี่ยม</strong> แขนตกที่ 2/3 ของ h_dry</div>
                                    </div>
                                </label>

                                <label className={`flex items-start space-x-3 p-3 print:p-1.5 bg-white border border-slate-100 rounded-lg cursor-pointer transition shadow-sm print:shadow-none ${calc.h_dry === 0 || calc.h_w === 0 ? 'opacity-40 grayscale bg-slate-50 cursor-not-allowed' : 'hover:border-orange-300'}`}>
                                    <input type="checkbox" className="mt-1 w-5 h-5 accent-orange-500 no-print" checked={showP2Rect} onChange={e => setShowP2Rect(e.target.checked)} disabled={calc.h_dry === 0 || calc.h_w === 0} />
                                    <div>
                                        <div className="font-bold print:text-xs text-orange-600">P2b: ดินแห้ง (ส่วนสี่เหลี่ยม)</div>
                                        <div className="text-xs print:text-[10px] print:leading-tight text-slate-500 mt-1 print:mt-0">มวลดินแห้งข้างบนกดทับดินเปียกข้างล่าง ทำตัวเสมือน Surcharge อีกก้อน เป็น <strong className="text-orange-700">สี่เหลี่ยม</strong> ในโซนล่าง</div>
                                    </div>
                                </label>

                                <label className={`flex items-start space-x-3 p-3 print:p-1.5 bg-white border border-slate-100 rounded-lg cursor-pointer transition shadow-sm print:shadow-none ${calc.h_w === 0 ? 'opacity-40 grayscale bg-slate-50 cursor-not-allowed' : 'hover:border-blue-300'}`}>
                                    <input type="checkbox" className="mt-1 w-5 h-5 accent-blue-500 no-print" checked={showP3} onChange={e => setShowP3(e.target.checked)} disabled={calc.h_w === 0} />
                                    <div>
                                        <div className="font-bold print:text-xs text-blue-600">P3: ดินเปียก/จมน้ำ</div>
                                        <div className="text-xs print:text-[10px] print:leading-tight text-slate-500 mt-1 print:mt-0">ดินใต้ระดับน้ำมีแรงลอยตัวพยุง เริ่มจาก 0 ที่ระดับน้ำ เป็น <strong className="text-blue-700">สามเหลี่ยม</strong> แขน 2/3 วัดจากผิวน้ำ</div>
                                    </div>
                                </label>

                                <label className={`flex items-start space-x-3 p-3 print:p-1.5 bg-white border border-slate-100 rounded-lg cursor-pointer transition shadow-sm print:shadow-none ${calc.h_w === 0 ? 'opacity-40 grayscale bg-slate-50 cursor-not-allowed' : 'hover:border-indigo-300'}`}>
                                    <input type="checkbox" className="mt-1 w-5 h-5 accent-indigo-700 no-print" checked={showP4} onChange={e => setShowP4(e.target.checked)} disabled={calc.h_w === 0} />
                                    <div>
                                        <div className="font-bold print:text-xs text-indigo-800">P4: แรงดันน้ำ (Hydrostatic)</div>
                                        <div className="text-xs print:text-[10px] print:leading-tight text-slate-500 mt-1 print:mt-0">น้ำเป็นของไหล ไม่มีแรงเสียดทาน (Ka = 1) ใช้ &gamma;_w คูณตรงๆ เป็น <strong className="text-indigo-700">สามเหลี่ยม</strong></div>
                                    </div>
                                </label>
                            </div>
                        </div>
                    </div>
                </div>
                );
            };

            const TabCalculations = () => {
                return (
                    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 animate-[fadeIn_0.3s_ease-in-out]">
                        <h3 className="font-bold text-lg text-slate-700 border-b pb-2">รายการคำนวณ (Detailed Calculations)</h3>
                        
                        <StepBox title="1. สัมประสิทธิ์แรงดันดิน (Lateral Earth Pressure Coefficient)">
                            <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
                                <div className={`p-3 border rounded shadow-sm ${calc.K_mode === 'ka' ? 'bg-blue-50 border-blue-300' : 'bg-white border-slate-200 opacity-60'}`}>
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">K<Sub text="a"/> (Active) {calc.K_mode === 'ka' && <span className="text-blue-600 text-xs">&larr; ใช้ค่านี้</span>}</div>
                                    <div className="text-slate-600">K<Sub text="a"/> = tan&sup2;(45 - &phi;/2) = tan&sup2;(45 - {soil.phi_backfill}/2)<Ref id="R1"/></div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.K_active.toFixed(3)}</div>
                                </div>
                                <div className={`p-3 border rounded shadow-sm ${calc.K_mode === 'k0' ? 'bg-blue-50 border-blue-300' : 'bg-white border-slate-200 opacity-60'}`}>
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">K<Sub text="0"/> (At-rest) {calc.K_mode === 'k0' && <span className="text-blue-600 text-xs">&larr; ใช้ค่านี้</span>}</div>
                                    <div className="text-slate-600">K<Sub text="0"/> = 1 - sin &phi; = 1 - sin({soil.phi_backfill}&deg;)<Ref id="R2"/></div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.K_rest.toFixed(3)}</div>
                                </div>
                            </div>
                            <div className="mt-3 text-xs text-slate-600 bg-slate-100 p-2 rounded border border-slate-200">
                                <strong>[C4]</strong> สภาวะ Active เกิดได้ต่อเมื่อกำแพงขยับออกจากดินราว 0.001-0.004H
                                กำแพงที่ยืนบนเสาเข็มถูกยึดไม่ให้ขยับ จึงต้องใช้ K<Sub text="0"/>
                                {pile.usePiles && calc.K_mode === 'ka' && <strong className="text-rose-600"> (ขณะนี้ใช้เสาเข็มแต่เลือก K_a อยู่)</strong>}
                            </div>
                        </StepBox>

                        <StepBox title="2. คำนวณหน่วยแรงดันดินด้านข้าง (Lateral Pressures, p)">
                            <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
                                <div className="bg-white p-3 border border-slate-200 rounded shadow-sm">
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">p<Sub text="1"/> (จาก Surcharge)</div>
                                    <div className="text-slate-600">p<Sub text="1"/> = K<Sub text="a"/> &times; Surcharge</div>
                                    <div className="text-slate-600">p<Sub text="1"/> = {calc.Ka.toFixed(3)} &times; {surcharge}</div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.p1.toFixed(2)} กก./ม.&sup2;</div>
                                </div>
                                <div className="bg-white p-3 border border-slate-200 rounded shadow-sm">
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">p<Sub text="2"/> (จากดินเหนือระดับน้ำ)</div>
                                    <div className="text-slate-600">p<Sub text="2"/> = K &times; &gamma;<Sub text="c"/> &times; h<Sub text="dry"/><Ref id="R5"/></div>
                                    <div className="text-slate-600">p<Sub text="2"/> = {calc.Ka.toFixed(3)} &times; {soil.gamma_c} &times; {calc.h_dry.toFixed(2)}</div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.p2.toFixed(2)} กก./ม.&sup2;</div>
                                </div>
                                <div className="bg-white p-3 border border-slate-200 rounded shadow-sm">
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">p<Sub text="3"/> (จากดินใต้ระดับน้ำ)</div>
                                    <div className="text-slate-600">p<Sub text="3"/> = K &times; (&gamma;<Sub text="sat"/> - &gamma;<Sub text="w"/>) &times; h<Sub text="w"/><Ref id="R4"/></div>
                                    <div className="text-slate-600">p<Sub text="3"/> = {calc.Ka.toFixed(3)} &times; {calc.gamma_sub} &times; {calc.h_w.toFixed(2)}</div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.p3.toFixed(2)} กก./ม.&sup2;</div>
                                </div>
                                <div className="bg-white p-3 border border-slate-200 rounded shadow-sm">
                                    <div className="font-semibold text-slate-700 border-b pb-1 mb-2">p<Sub text="4"/> (จากแรงดันน้ำสถิต)</div>
                                    <div className="text-slate-600">p<Sub text="4"/> = &gamma;<Sub text="w"/> &times; h<Sub text="w"/><Ref id="R7"/></div>
                                    <div className="text-slate-600">p<Sub text="4"/> = {calc.gamma_w} &times; {calc.h_w.toFixed(2)}</div>
                                    <div className="font-bold text-blue-700 mt-1">= {calc.p4.toFixed(2)} กก./ม.&sup2;</div>
                                </div>
                            </div>
                        </StepBox>

                        <StepBox title="3. แรงลัพธ์และโมเมนต์พลิกคว่ำ (รอบจุด Toe)">
                            <table className="w-full text-left border-collapse mt-2 text-sm">
                                <thead>
                                    <tr className="border-b border-slate-300">
                                        <th className="py-2">รายการ</th>
                                        <th>สมการ P (กก.)</th>
                                        <th>แรง (P)</th>
                                        <th>แขน (y)</th>
                                        <th>โมเมนต์ (M<Sub text="O"/>)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr className="border-b border-slate-100">
                                        <td className="py-2">P<Sub text="1"/> (Surcharge)</td>
                                        <td>p1 &times; (H+T1) &times; L<div className="text-[10px] text-slate-400 font-mono">{calc.p1.toFixed(1)} &times; {calc.H_tot.toFixed(2)} &times; {calc.L}</div></td>
                                        <td>{calc.P1.toFixed(2)}</td>
                                        <td>{calc.y1.toFixed(2)}</td>
                                        <td>{(calc.P1 * calc.y1).toFixed(2)}</td>
                                    </tr>
                                    <tr className="border-b border-slate-100">
                                        <td className="py-2">P<Sub text="2a"/> (ดินแห้ง-สามเหลี่ยม)</td>
                                        <td>&frac12; &times; p2 &times; h<Sub text="dry"/> &times; L<div className="text-[10px] text-slate-400 font-mono">0.5 &times; {calc.p2.toFixed(1)} &times; {calc.h_dry.toFixed(2)} &times; {calc.L}</div></td>
                                        <td>{calc.P2_tri.toFixed(2)}</td>
                                        <td>{calc.y2_tri.toFixed(2)}</td>
                                        <td>{(calc.P2_tri * calc.y2_tri).toFixed(2)}</td>
                                    </tr>
                                    <tr className="border-b border-slate-100">
                                        <td className="py-2">P<Sub text="2b"/> (ดินแห้ง-สี่เหลี่ยม)</td>
                                        <td>p2 &times; h<Sub text="w"/> &times; L<div className="text-[10px] text-slate-400 font-mono">{calc.p2.toFixed(1)} &times; {calc.h_w.toFixed(2)} &times; {calc.L}</div></td>
                                        <td>{calc.P2_rect.toFixed(2)}</td>
                                        <td>{calc.y2_rect.toFixed(2)}</td>
                                        <td>{(calc.P2_rect * calc.y2_rect).toFixed(2)}</td>
                                    </tr>
                                    <tr className="border-b border-slate-100">
                                        <td className="py-2">P<Sub text="3"/> (ดินจมน้ำ)</td>
                                        <td>&frac12; &times; p3 &times; h<Sub text="w"/> &times; L<div className="text-[10px] text-slate-400 font-mono">0.5 &times; {calc.p3.toFixed(1)} &times; {calc.h_w.toFixed(2)} &times; {calc.L}</div></td>
                                        <td>{calc.P3.toFixed(2)}</td>
                                        <td>{calc.y3.toFixed(2)}</td>
                                        <td>{(calc.P3 * calc.y3).toFixed(2)}</td>
                                    </tr>
                                    <tr className="border-b border-slate-200">
                                        <td className="py-2">P<Sub text="4"/> (น้ำ)</td>
                                        <td>&frac12; &times; p4 &times; h<Sub text="w"/> &times; L<div className="text-[10px] text-slate-400 font-mono">0.5 &times; {calc.p4.toFixed(1)} &times; {calc.h_w.toFixed(2)} &times; {calc.L}</div></td>
                                        <td>{calc.P4.toFixed(2)}</td>
                                        <td>{calc.y4.toFixed(2)}</td>
                                        <td>{(calc.P4 * calc.y4).toFixed(2)}</td>
                                    </tr>
                                    <tr className="font-bold text-slate-800 bg-slate-100">
                                        <td colSpan="2" className="py-2 text-right pr-4">รวม (Total):</td>
                                        <td>&Sigma;P = {calc.sumP.toFixed(2)}</td>
                                        <td></td>
                                        <td className="text-rose-600">&Sigma;M<Sub text="O"/> = {calc.MO.toFixed(2)}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </StepBox>

                    </div>
                );
            }

            const TabResisting = () => {
                const scale = Math.min(500 / calc.B, 250 / (geom.H + geom.T1), 150);
                const scaleX = scale; 
                const scaleY = scale;    
                const x0 = (750 - (calc.B * scaleX)) / 2;   
                const y0 = 350; 

                const svgH = geom.H * scaleY;
                const svgT1 = geom.T1 * scaleY;
                const svgC = geom.C * scaleX;
                const svgD = geom.D * scaleX;
                const svgG = geom.G * scaleX;
                const svgF = geom.F * scaleX;
                const svgB = calc.B * scaleX;
                const svgm = calc.m * scaleX;
                const svgd2 = calc.d2 * scaleY;
                const svgd3 = calc.d3 * scaleY;

                return (
                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm animate-[fadeIn_0.3s_ease-in-out]">
                    <h3 className="font-bold text-lg text-slate-700 mb-4 border-b pb-2">แรงต้านทานแนวดิ่ง (Resisting Forces)</h3>
                    
                    <div className="bg-emerald-50 print:bg-white text-emerald-800 print:text-slate-800 p-4 print:p-2 rounded-lg mb-6 print:mb-2 text-sm print:text-xs font-medium grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 print:grid-cols-5 gap-y-3 print:gap-y-1 gap-x-4 border border-emerald-100 print:border-slate-300 shadow-sm">
                        <div>C (Toe): {geom.C.toFixed(2)} ม.</div>
                        <div>D (Stem Bot): {geom.D.toFixed(2)} ม.</div>
                        <div>G (Stem Top): {geom.G.toFixed(2)} ม.</div>
                        <div>F (Heel): {geom.F.toFixed(2)} ม.</div>
                        <div>m (ระยะลาด D-G): {calc.m.toFixed(2)} ม.</div>
                        <div>H (Stem): {geom.H.toFixed(2)} ม.</div>
                        <div>T<Sub text="1"/> (Base): {geom.T1.toFixed(2)} ม.</div>
                        <div>d<Sub text="2"/> (ดินแห้ง): {calc.d2.toFixed(2)} ม.</div>
                        <div>d<Sub text="3"/> (ดินเปียก): {calc.d3.toFixed(2)} ม.</div>
                        <div>Surcharge: {surcharge} กก./ม.&sup2;</div>
                        <div>&gamma;<Sub text="compact"/>: {soil.gamma_c} กก./ม.&sup3;</div>
                        <div>&gamma;<Sub text="sat"/>: {soil.gamma_sat} กก./ม.&sup3;</div>
                        <div>น้ำหนักคอนกรีต: {gamma_conc} กก./ม.&sup3;</div>
                        <div>W<Sub text="dry"/> (ดินเหนือ Stem): {calc.W5_dry.toFixed(2)} กก.</div>
                        <div>W<Sub text="wet"/> (ดินเหนือ Stem): {calc.W5_wet.toFixed(2)} กก.</div>
                    </div>

                    <div className="flex flex-col gap-6 print:gap-2 mt-4 print:mt-0">
                        <div className="bg-slate-50 print:bg-transparent rounded-xl min-w-0 flex flex-col items-center justify-center p-3 sm:p-6 print:p-0 border border-slate-200 print:border-none overflow-visible">
                            <h4 className="text-base print:text-sm font-semibold text-slate-700 mb-4 print:mb-2 w-full text-center">สัดส่วนพื้นที่หน้าตัด และ Dimensions (ไดอะแกรม)</h4>
                            <div className="overflow-x-auto w-full max-w-full print:overflow-visible"><svg viewBox="0 0 750 450" className="w-full min-w-[560px] print:min-w-0 max-w-3xl print:max-w-xl h-auto drop-shadow-sm mx-auto">
                                <line x1="20" y1={y0 - svgH - svgT1} x2="730" y2={y0 - svgH - svgT1} stroke="#94a3b8" strokeWidth="2" strokeDasharray="5,5" />
                                
                                <rect x={x0} y={y0 - svgT1} width={svgC} height={svgT1} fill="#94a3b8" stroke="#475569" strokeWidth="1" />
                                {geom.C > 0 && <text x={x0 + svgC/2} y={y0 - svgT1/2 + 5} fill="#1e293b" fontSize="14" textAnchor="middle" fontWeight="bold">W1</text>}

                                <rect x={x0 + svgC} y={y0 - svgT1} width={svgD + svgF} height={svgT1} fill="#cbd5e1" stroke="#475569" strokeWidth="1" />
                                <text x={x0 + svgC + (svgD+svgF)/2} y={y0 - svgT1/2 + 5} fill="#1e293b" fontSize="14" textAnchor="middle" fontWeight="bold">W4</text>

                                <rect x={x0 + svgC} y={y0 - svgT1 - svgH} width={svgG} height={svgH} fill="#e2e8f0" stroke="#475569" strokeWidth="1" />
                                {svgG >= 22 && <text x={x0 + svgC + svgG/2} y={y0 - svgT1 - svgH/2 + 5} fill="#1e293b" fontSize="14" textAnchor="middle" fontWeight="bold">W2</text>}

                                {calc.m > 0 && (
                                    <g>
                                        <polygon points={`${x0+svgC+svgG},${y0-svgT1-svgH} ${x0+svgC+svgD},${y0-svgT1} ${x0+svgC+svgG},${y0-svgT1}`} fill="#f1f5f9" stroke="#475569" strokeWidth="1" />
                                        {(svgm >= 26) && <text x={x0 + svgC + svgG + svgm/3} y={y0 - svgT1 - svgH/3 + 5} fill="#1e293b" fontSize="14" textAnchor="middle" fontWeight="bold">W3</text>}
                                    </g>
                                )}

                                {calc.m > 0 && (
                                    <g>
                                        <polygon points={`${x0+svgC+svgG},${y0-svgT1-svgH} ${x0+svgC+svgD},${y0-svgT1-svgH} ${x0+svgC+svgD},${y0-svgT1}`} fill="#fde68a" stroke="#d97706" strokeWidth="1" />
                                        {(svgm >= 26) && <text x={x0 + svgC + svgG + svgm*2/3} y={y0 - svgT1 - svgH*2/3 + 5} fill="#92400e" fontSize="14" textAnchor="middle" fontWeight="bold">W5</text>}
                                    </g>
                                )}

                                {calc.d2 > 0 && (
                                    <g>
                                        <rect x={x0 + svgC + svgD} y={y0 - svgT1 - svgH} width={svgF} height={svgd2} fill="#fcd34d" stroke="#d97706" strokeWidth="1" />
                                        {(svgd2 >= 16 && svgF >= 26) && <text x={x0 + svgC + svgD + svgF/2} y={y0 - svgT1 - svgH + svgd2/2 + 5} fill="#92400e" fontSize="14" textAnchor="middle" fontWeight="bold">W6</text>}
                                    </g>
                                )}

                                {calc.d3 > 0 && (
                                    <g>
                                        <rect x={x0 + svgC + svgD} y={y0 - svgT1 - svgH + svgd2} width={svgF} height={svgd3} fill="#93c5fd" stroke="#2563eb" strokeWidth="1" />
                                        {(svgd3 >= 16 && svgF >= 26) && <text x={x0 + svgC + svgD + svgF/2} y={y0 - svgT1 - svgH + svgd2 + svgd3/2 + 5} fill="#1e3a8a" fontSize="14" textAnchor="middle" fontWeight="bold">W7</text>}
                                    </g>
                                )}

                                {surcharge > 0 && (
                                    <g>
                                        <rect x={x0 + svgC + svgG} y={y0 - svgT1 - svgH - 25} width={svgm + svgF} height={25} fill="rgba(14, 165, 233, 0.1)" stroke="#0ea5e9" strokeDasharray="4" strokeWidth="1" />
                                        <text x={x0 + svgC + svgG + (svgm+svgF)/2} y={y0 - svgT1 - svgH - 7} fill="#0369a1" fontSize="14" textAnchor="middle" fontWeight="bold">W8 (Surcharge)</text>
                                    </g>
                                )}

                                {/* Dimensions Bottom */}
                                <g stroke="#64748b" strokeWidth="1">
                                    <line x1={x0} y1={y0 + 35} x2={x0 + svgB} y2={y0 + 35} />
                                    <line x1={x0} y1={y0 + 30} x2={x0} y2={y0 + 40} />
                                    {geom.C > 0 && <line x1={x0 + svgC} y1={y0 + 30} x2={x0 + svgC} y2={y0 + 40} />}
                                    <line x1={x0 + svgC + svgD} y1={y0 + 30} x2={x0 + svgC + svgD} y2={y0 + 40} />
                                    <line x1={x0 + svgB} y1={y0 + 30} x2={x0 + svgB} y2={y0 + 40} />
                                </g>
                                <g fill="#475569" fontSize="13" textAnchor="middle" fontFamily="sans-serif">
                                    {geom.C > 0 && <text x={x0 + svgC/2} y={y0 + 55}>C={geom.C}</text>}
                                    <text x={x0 + svgC + svgD/2} y={y0 + 55}>D={geom.D}</text>
                                    <text x={x0 + svgC + svgD + svgF/2} y={y0 + 55}>F={geom.F}</text>
                                </g>

                                {/* Dimensions Top */}
                                <g stroke="#64748b" strokeWidth="1">
                                    {geom.G > 0 && <line x1={x0 + svgC} y1={y0 - svgT1 - svgH - 40} x2={x0 + svgC + svgG} y2={y0 - svgT1 - svgH - 40} />}
                                    {calc.m > 0 && <line x1={x0 + svgC + svgG} y1={y0 - svgT1 - svgH - 40} x2={x0 + svgC + svgD} y2={y0 - svgT1 - svgH - 40} />}
                                    
                                    <line x1={x0 + svgC} y1={y0 - svgT1 - svgH - 45} x2={x0 + svgC} y2={y0 - svgT1 - svgH - 35} />
                                    {geom.G > 0 && <line x1={x0 + svgC + svgG} y1={y0 - svgT1 - svgH - 45} x2={x0 + svgC + svgG} y2={y0 - svgT1 - svgH - 35} />}
                                    {calc.m > 0 && <line x1={x0 + svgC + svgD} y1={y0 - svgT1 - svgH - 45} x2={x0 + svgC + svgD} y2={y0 - svgT1 - svgH - 35} />}
                                </g>
                                <g fill="#475569" fontSize="13" fontFamily="sans-serif">
                                    {geom.G > 0 && <text x={calc.m > 0 ? (x0 + svgC + svgG - 5) : (x0 + svgC + svgG/2)} y={y0 - svgT1 - svgH - 50} textAnchor={calc.m > 0 ? "end" : "middle"}>G={geom.G}</text>}
                                    {calc.m > 0 && <text x={geom.G > 0 ? (x0 + svgC + svgG + 5) : (x0 + svgC + svgD/2)} y={y0 - svgT1 - svgH - 50} textAnchor={geom.G > 0 ? "start" : "middle"}>m={calc.m.toFixed(2)}</text>}
                                </g>

                                {/* Dimensions Left */}
                                <g stroke="#64748b" strokeWidth="1">
                                    <line x1={x0 - 35} y1={y0} x2={x0 - 35} y2={y0 - svgT1 - svgH} />
                                    <line x1={x0 - 40} y1={y0} x2={x0 - 30} y2={y0} />
                                    <line x1={x0 - 40} y1={y0 - svgT1} x2={x0 - 30} y2={y0 - svgT1} />
                                    <line x1={x0 - 40} y1={y0 - svgT1 - svgH} x2={x0 - 30} y2={y0 - svgT1 - svgH} />
                                </g>
                                <g fill="#475569" fontSize="13" textAnchor="end" dominantBaseline="middle" fontFamily="sans-serif">
                                    <text x={x0 - 45} y={y0 - svgT1/2}>T1={geom.T1}</text>
                                    <text x={x0 - 45} y={y0 - svgT1 - svgH/2}>H={geom.H}</text>
                                </g>

                                {/* Dimensions Right */}
                                <g stroke="#64748b" strokeWidth="1">
                                    <line x1={x0 + svgB + 20} y1={y0 - svgT1 - svgH} x2={x0 + svgB + 20} y2={y0 - svgT1} />
                                    <line x1={x0 + svgB + 15} y1={y0 - svgT1 - svgH} x2={x0 + svgB + 25} y2={y0 - svgT1 - svgH} />
                                    {calc.d3 > 0 && calc.d2 > 0 && <line x1={x0 + svgB + 15} y1={y0 - svgT1 - svgH + svgd2} x2={x0 + svgB + 25} y2={y0 - svgT1 - svgH + svgd2} />}
                                    <line x1={x0 + svgB + 15} y1={y0 - svgT1} x2={x0 + svgB + 25} y2={y0 - svgT1} />
                                </g>
                                <g fill="#475569" fontSize="13" textAnchor="start" dominantBaseline="middle" fontFamily="sans-serif">
                                    {calc.d2 > 0 && <text x={x0 + svgB + 30} y={y0 - svgT1 - svgH + svgd2/2}>d2={calc.d2.toFixed(2)}</text>}
                                    {calc.d3 > 0 && <text x={x0 + svgB + 30} y={y0 - svgT1 - svgH + svgd2 + svgd3/2}>d3={calc.d3.toFixed(2)}</text>}
                                </g>

                                <circle cx={x0} cy={y0} r="6" fill="#dc2626" />
                                <text x={x0 - 15} y={y0 + 15} fill="#dc2626" fontSize="14" fontWeight="bold" textAnchor="end">จุดหมุน Toe</text>
                            </svg></div>
                        </div>
                        
                        <div className="w-full">
                            <StepBox title="คำนวณน้ำหนักและโมเมนต์ต้านทาน (รอบจุด Toe หน้าสุด x = 0)">
                                <div className="mb-3 text-xs bg-sky-50 print:bg-transparent border border-sky-200 text-sky-900 rounded p-2 leading-snug">
                                    <strong>[C1]</strong> W<Sub text="5"/>, W<Sub text="7"/> ใช้ &gamma;<Sub text="sat"/> (น้ำหนักรวม) จึงต้องหักแรงดันน้ำยกใต้ฐาน (U) ออก มิฉะนั้นจะเป็นการนับน้ำหนักน้ำเป็นแรงต้าน
                                    &nbsp;|&nbsp; <strong>[C6]</strong> W<Sub text="8"/> เป็นน้ำหนักจร จึงคำนวณทั้งกรณีที่มีและไม่มีในฝั่งแรงต้าน
                                </div>
                                <table className="w-full text-left border-collapse mt-2 print:mt-0 text-sm print:text-xs [&_td]:print:py-1 [&_th]:print:py-1">
                                    <thead>
                                        <tr className="border-b border-slate-300">
                                            <th className="py-2">รายการ</th>
                                            <th>สมการคำนวณน้ำหนัก</th>
                                            <th>น้ำหนัก (W) กก.</th>
                                            <th>แขน (x)</th>
                                            <th>โมเมนต์ (M<Sub text="R"/>)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#94a3b8] mr-2 border border-[#475569]"></span>W<Sub text="1"/>: ฐานรากส่วน Toe</td>
                                            <td>C &times; T1 &times; &gamma;<Sub text="c"/> &times; L<div className="text-[10px] text-slate-400 font-mono">{geom.C} &times; {geom.T1} &times; {gamma_conc} &times; {calc.L}</div></td>
                                            <td>{calc.w1.toFixed(2)}</td>
                                            <td>{calc.x1.toFixed(2)}</td>
                                            <td>{(calc.w1 * calc.x1).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#e2e8f0] mr-2 border border-[#475569]"></span>W<Sub text="2"/>: กำแพงส่วนสี่เหลี่ยม</td>
                                            <td>G &times; H &times; &gamma;<Sub text="c"/> &times; L<div className="text-[10px] text-slate-400 font-mono">{geom.G} &times; {geom.H} &times; {gamma_conc} &times; {calc.L}</div></td>
                                            <td>{calc.w2.toFixed(2)}</td>
                                            <td>{calc.x2.toFixed(2)}</td>
                                            <td>{(calc.w2 * calc.x2).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#f1f5f9] mr-2 border border-[#475569]"></span>W<Sub text="3"/>: กำแพงส่วนสามเหลี่ยม</td>
                                            <td>&frac12; &times; m &times; H &times; &gamma;<Sub text="c"/> &times; L<div className="text-[10px] text-slate-400 font-mono">0.5 &times; {calc.m.toFixed(3)} &times; {geom.H} &times; {gamma_conc} &times; {calc.L}</div></td>
                                            <td>{calc.w3.toFixed(2)}</td>
                                            <td>{calc.x3.toFixed(2)}</td>
                                            <td>{(calc.w3 * calc.x3).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#cbd5e1] mr-2 border border-[#475569]"></span>W<Sub text="4"/>: ฐานรากส่วน Stem+Heel</td>
                                            <td>(D + F) &times; T1 &times; &gamma;<Sub text="c"/> &times; L<div className="text-[10px] text-slate-400 font-mono">({geom.D} + {geom.F}) &times; {geom.T1} &times; {gamma_conc} &times; {calc.L}</div></td>
                                            <td>{calc.w4.toFixed(2)}</td>
                                            <td>{calc.x4.toFixed(2)}</td>
                                            <td>{(calc.w4 * calc.x4).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#fde68a] mr-2 border border-[#d97706]"></span>W<Sub text="5"/>: ดินบนกำแพงเหนือ Stem</td>
                                            <td>(W<Sub text="dry"/> + W<Sub text="wet"/>) &times; L</td>
                                            <td>{calc.w5.toFixed(2)}</td>
                                            <td>{calc.x5.toFixed(2)}</td>
                                            <td>{(calc.w5 * calc.x5).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#fcd34d] mr-2 border border-[#d97706]"></span>W<Sub text="6"/>: ดินแห้งบน Heel</td>
                                            <td>F &times; d2 &times; &gamma;<Sub text="compact"/> &times; L</td>
                                            <td>{calc.w6.toFixed(2)}</td>
                                            <td>{calc.x6.toFixed(2)}</td>
                                            <td>{(calc.w6 * calc.x6).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-100">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#93c5fd] mr-2 border border-[#2563eb]"></span>W<Sub text="7"/>: ดินเปียกบน Heel</td>
                                            <td>F &times; d3 &times; &gamma;<Sub text="sat"/> &times; L</td>
                                            <td>{calc.w7.toFixed(2)}</td>
                                            <td>{calc.x7.toFixed(2)}</td>
                                            <td>{(calc.w7 * calc.x7).toFixed(2)}</td>
                                        </tr>
                                        <tr className="border-b border-slate-200">
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#e0f2fe] mr-2 border border-[#0ea5e9]"></span>W<Sub text="8"/>: Surcharge บนดินถม</td>
                                            <td>Surcharge &times; (m + F) &times; L</td>
                                            <td>{calc.w8.toFixed(2)}</td>
                                            <td>{calc.x8.toFixed(2)}</td>
                                            <td>{(calc.w8 * calc.x8).toFixed(2)}</td>
                                        </tr>
                                        <tr className="font-semibold text-slate-700 bg-slate-50">
                                            <td colSpan="2" className="py-2 text-right pr-4">รวมน้ำหนักลง (W<Sub text="1"/>..W<Sub text="8"/>):</td>
                                            <td>{calc.sumV.toFixed(2)}</td>
                                            <td></td>
                                            <td>{calc.MR.toFixed(2)}</td>
                                        </tr>
                                        {/* ═══ [C1] แรงดันน้ำยกใต้ฐานราก ═══ */}
                                        <tr className={`border-b border-slate-200 ${calc.U > 0 ? 'bg-rose-50' : 'opacity-50'}`}>
                                            <td className="py-2 whitespace-nowrap"><span className="inline-block w-3 h-3 bg-[#bae6fd] mr-2 border border-[#0284c7]"></span>U: แรงดันน้ำยกใต้ฐาน<Ref id="R8"/> <span className="text-rose-600 font-bold">(ลบ)</span></td>
                                            <td>&frac12; &times; (u<Sub text="toe"/> + u<Sub text="heel"/>) &times; B &times; L<div className="text-[10px] text-slate-400 font-mono">0.5 &times; ({calc.u_toe.toFixed(1)} + {calc.u_heel.toFixed(1)}) &times; {calc.B.toFixed(2)} &times; {calc.L}</div></td>
                                            <td className="text-rose-600">{calc.U > 0 ? '-' : ''}{calc.U.toFixed(2)}</td>
                                            <td>{calc.x_U.toFixed(2)}</td>
                                            <td className="text-rose-600">{calc.M_U > 0 ? '-' : ''}{calc.M_U.toFixed(2)}</td>
                                        </tr>
                                        <tr className="font-bold text-slate-800 bg-slate-100">
                                            <td colSpan="2" className="py-2 text-right pr-4">สุทธิ LC1 (รวม Surcharge จร):</td>
                                            <td className="text-blue-600">&Sigma;V = {calc.LC1.V.toFixed(2)}</td>
                                            <td></td>
                                            <td className="text-emerald-600">&Sigma;M<Sub text="R"/> = {calc.LC1.Mr.toFixed(2)}</td>
                                        </tr>
                                        <tr className="font-bold text-slate-800 bg-amber-50">
                                            <td colSpan="2" className="py-2 text-right pr-4">สุทธิ LC2 (ตัด W<Sub text="8"/> ออกจากแรงต้าน):</td>
                                            <td className="text-blue-600">&Sigma;V = {calc.LC2.V.toFixed(2)}</td>
                                            <td></td>
                                            <td className="text-emerald-600">&Sigma;M<Sub text="R"/> = {calc.LC2.Mr.toFixed(2)}</td>
                                        </tr>
                                    </tbody>
                                </table>
                            </StepBox>
                        </div>
                    </div>
                </div>
                );
            };

            const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : (v > 0 ? '\u221E' : '-'));

            /* ตารางเปรียบเทียบกรณีบรรทุก LC1 / LC2  [C6] */
            const LoadCaseTable = () => (
                <StepBox title="กรณีบรรทุกที่ตรวจสอบ (Load Cases)">
                    <div className="text-xs bg-amber-50 print:bg-transparent border border-amber-200 text-amber-900 rounded p-2 mb-3 leading-snug">
                        <strong>[C6]</strong> Surcharge จร (W<Sub text="8"/>) หายไปเมื่อไหร่ก็ได้ จึงพึ่งเป็นแรงต้านไม่ได้
                        โปรแกรมคำนวณทั้งสองกรณีแล้วใช้ค่าที่วิกฤตที่สุดตัดสินทุกหัวข้อ
                        {calc.U > 0 && <span> &nbsp;|&nbsp; <strong>[C1]</strong> ทั้งสองกรณีหักแรงดันน้ำยกใต้ฐาน U = {calc.U.toFixed(0)} กก. แล้ว</span>}
                    </div>
                    <table className="w-full text-left border-collapse text-sm print:text-xs">
                        <thead>
                            <tr className="border-b border-slate-300 text-slate-600">
                                <th className="py-2">กรณี</th>
                                <th>&Sigma;V สุทธิ</th>
                                <th>&Sigma;M<Sub text="R"/> สุทธิ</th>
                                <th>F.S.<Sub text="OT"/></th>
                                <th>F.S.<Sub text="Slide"/></th>
                                <th><span className="overline">X</span></th>
                                <th>e</th>
                                <th>q<Sub text="max"/></th>
                                {calc.inclOn && <th>q&prime; / i&middot;q<Sub text="allow"/></th>}
                            </tr>
                        </thead>
                        <tbody>
                            {calc.cases.map(c => (
                                <tr key={c.label} className="border-b border-slate-100">
                                    <td className="py-2 font-semibold whitespace-nowrap">
                                        {c.label}
                                        <span className="block text-[10px] text-slate-500 font-normal">
                                            {c.withSurchargeV ? 'Surcharge ทั้งสองด้าน' : 'Surcharge เฉพาะด้านผลัก'}
                                        </span>
                                    </td>
                                    <td>{c.V.toFixed(0)}</td>
                                    <td>{c.Mr.toFixed(0)}</td>
                                    <td className={c.FS_ot < fsOtReq ? 'text-rose-600 font-bold' : ''}>{fmt(c.FS_ot)}</td>
                                    <td className={c.FS_slide < fsSlideReq ? 'text-rose-600 font-bold' : ''}>{fmt(c.FS_slide)}</td>
                                    <td>{c.X_bar.toFixed(3)}</td>
                                    <td className={!c.inMid ? 'text-rose-600 font-bold' : ''}>{c.e.toFixed(3)}</td>
                                    <td className={c.q_max > base.q_allow ? 'text-rose-600 font-bold' : ''}>{fmt(c.q_max, 0)}</td>
                                    {calc.inclOn && <td className={!c.okIncl ? 'text-rose-600 font-bold' : ''}>{fmt(c.q_eff, 0)} / {fmt(c.q_lim, 0)}</td>}
                                </tr>
                            ))}
                            <tr className="font-bold bg-slate-100 text-slate-800">
                                <td className="py-2">ค่าที่ใช้ตัดสิน</td>
                                <td colSpan="2" className="text-slate-500 font-normal text-xs">วิกฤตสุดของแต่ละหัวข้อ</td>
                                <td className={calc.okOT ? 'text-emerald-600' : 'text-rose-600'}>{fmt(calc.FS_ot)}</td>
                                <td className={calc.okSlide ? 'text-emerald-600' : 'text-rose-600'}>{fmt(calc.FS_slide)}</td>
                                <td>{calc.X_bar.toFixed(3)}</td>
                                <td className={calc.okEcc ? '' : 'text-rose-600'}>{calc.e.toFixed(3)}</td>
                                <td className={calc.okBearQ ? 'text-emerald-600' : 'text-rose-600'}>{fmt(calc.q_max, 0)}</td>
                                {calc.inclOn && <td className={calc.okIncl ? 'text-emerald-600' : 'text-rose-600'}>{fmt(calc.govIncl.q_eff, 0)} / {fmt(calc.govIncl.q_lim, 0)}</td>}
                            </tr>
                        </tbody>
                    </table>
                </StepBox>
            );

            const TabStability = () => (
                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 animate-[fadeIn_0.3s_ease-in-out]">
                    <h3 className="font-bold text-lg text-slate-700 border-b pb-2">ตรวจสอบเสถียรภาพ (Stability Checks)</h3>

                    <div className="bg-sky-50 print:bg-white text-sky-800 print:text-slate-800 p-4 rounded-lg mb-6 text-sm font-medium grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-y-3 gap-x-4 border border-sky-100 print:border-slate-300 shadow-sm">
                        <div>&Sigma;M<Sub text="R"/> (W1..W8) = {calc.MR.toFixed(2)}</div>
                        <div>&Sigma;M<Sub text="O"/> = {calc.MO.toFixed(2)}</div>
                        <div>&Sigma;V (W1..W8) = {calc.sumV.toFixed(2)}</div>
                        <div>&Sigma;P = {calc.sumP.toFixed(2)}</div>
                        <div>f = tan&delta; = tan({calc.delta_deg.toFixed(1)}&deg;) = {calc.f_calc.toFixed(3)}</div>
                        <div>K ที่ใช้ = {calc.Ka.toFixed(3)} ({calc.K_mode === 'k0' ? 'K\u2080' : 'K\u2090'})</div>
                        <div className={calc.U > 0 ? 'text-rose-700 font-bold' : ''}>U (uplift) = {calc.U.toFixed(2)}</div>
                        <div>M<Sub text="U"/> = {calc.M_U.toFixed(2)}</div>
                    </div>

                    {LoadCaseTable()}

                    <StepBox title="1. ตรวจสอบการพลิกคว่ำ (Overturning)">
                        <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mb-2">
                            <span>F.S.<Sub text="OT"/><Ref id="R9"/> = </span>
                            {safety.otMethod === 'subtract'
                                ? <Fraction top={<span>&Sigma;M<Sub text="R"/> - M<Sub text="U"/></span>} bottom={<span>&Sigma;M<Sub text="O"/></span>} />
                                : <Fraction top={<span>&Sigma;M<Sub text="R"/></span>} bottom={<span>&Sigma;M<Sub text="O"/> + M<Sub text="U"/></span>} />}
                            <span>=</span>
                            <Fraction top={calc.govOT.OT_num.toFixed(2)} bottom={calc.govOT.OT_den.toFixed(2)} />
                            <span className="font-bold text-lg">= {fmt(calc.FS_ot)}</span>
                            <span className="text-xs text-slate-500">(กรณีวิกฤต: {calc.govOT.label})</span>
                        </div>
                        <div className="mt-3">
                            สรุป: {fmt(calc.FS_ot)} {calc.okOT
                                ? <span className="text-emerald-600 font-bold">&ge; {fsOtReq.toFixed(2)} (ผ่านเกณฑ์)</span>
                                : <span className="text-rose-600 font-bold">{"<"} {fsOtReq.toFixed(2)} (ไม่ผ่านเกณฑ์)</span>}
                        </div>
                    </StepBox>

                    <StepBox title="2. ตรวจสอบการลื่นไถล (Sliding)">
                        <div className="flex items-center flex-wrap gap-x-4 gap-y-2 mb-2">
                            <span>F.S.<Sub text="Slide"/><Ref id="R10"/> = </span>
                            <Fraction top={<span>f &times; (&Sigma;V - U){calc.c_adh > 0 && <span> + c<Sub text="a"/> &times; B<Sub text="eff"/> &times; L</span>}</span>} bottom={<span>&Sigma;P</span>} />
                            <span>=</span>
                            <Fraction top={`${calc.f_calc.toFixed(3)} \u00D7 ${calc.govSL.V.toFixed(2)}` + (calc.c_adh > 0 ? ` + ${calc.govSL.H_adh.toFixed(2)}` : '')} bottom={calc.sumP.toFixed(2)} />
                            <span className="font-bold text-lg">= {fmt(calc.FS_slide)}</span>
                            <span className="text-xs text-slate-500">(กรณีวิกฤต: {calc.govSL.label})</span>
                        </div>
                        <div className="mt-3">
                            สรุป: {fmt(calc.FS_slide)} {calc.okSlide
                                ? <span className="text-emerald-600 font-bold">&ge; {fsSlideReq.toFixed(2)} (ผ่านเกณฑ์)</span>
                                : <span className="text-rose-600 font-bold">{"<"} {fsSlideReq.toFixed(2)} (ไม่ผ่านเกณฑ์)</span>}
                        </div>
                        <div className="mt-2 text-xs text-slate-500">
                            * ไม่คิดแรงดันดินด้านรับ (Passive){calc.c_adh > 0 ? '' : ' และไม่คิดแรงยึดเกาะ (cohesion) ที่ก้นฐาน'} &mdash; เป็นการคิดแบบปลอดภัย
                            &nbsp;ใช้ &delta; = {calc.deltaRatio === 1 ? '\u03C6' : (Math.abs(calc.deltaRatio - 2 / 3) < 1e-6 ? '\u2154\u03C6' : calc.deltaRatio.toFixed(2) + '\u03C6')}<sub>base</sub>
                            {Math.abs(calc.deltaRatio - 1) > 1e-9 ? ' (รุ่นก่อนใช้ \u03B4 = \u03C6 ซึ่งให้ F.S. สูงเกินจริง)' : ' (แบบเดิม ผู้ใช้เลือกเอง)'}
                        </div>
                        {pile.usePiles && (
                            <div className="mt-3 p-3 bg-indigo-50 print:bg-transparent border border-indigo-200 rounded text-sm text-indigo-900 leading-snug print:break-inside-avoid">
                                <strong>เมื่อใช้ฐานรากเสาเข็ม ค่า F.S. ข้างบนไม่ใช่กลไกที่ควบคุมการออกแบบ</strong> เพราะคิดจากสมมติว่าน้ำหนักทั้งหมดกดลงบนดิน
                                {pile.designMode === 'full'
                                    ? <span> โหมด Full Load สมมติว่าดินไม่รับแรงกดเลย จึงไม่มีแรงเสียดทานที่ก้นฐาน แรงผลักทั้งหมด {calc.P_grp_gov.toFixed(0)} กก./ช่วง ถูกส่งไปเป็นแรงเฉือนในเสาเข็ม</span>
                                    : <span> โหมด Piled Raft ดินรับแรงกดจริง จึงมีแรงเสียดทานช่วย {calc.H_fric_sys.toFixed(0)} กก. และเสาเข็มรับส่วนที่เหลือ</span>}
                                <div className="mt-2 pt-2 border-t border-indigo-200 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-2 text-xs">
                                    <div>แรงผลักต่อช่วง: <strong>{calc.P_grp_gov.toFixed(0)}</strong> กก.</div>
                                    <div>กำลังต้านรวม: <strong>{calc.R_slide_sys.toFixed(0)}</strong> กก.
                                        <span className="text-indigo-600"> ({calc.H_fric_sys.toFixed(0)} เสียดทาน + {(calc.N_piles * (calc.shearCapValid ? calc.shearCap : 0)).toFixed(0)} เข็ม)</span></div>
                                    <div>ใช้กำลัง: <strong className={calc.util_slide_sys <= 1 ? 'text-emerald-700' : 'text-rose-700'}>
                                        {Number.isFinite(calc.util_slide_sys) ? (100 * calc.util_slide_sys).toFixed(0) + '%' : '-'}</strong>
                                        {' '}{calc.util_slide_sys <= 1 ? '(ผ่าน)' : '(เกิน)'}
                                        {calc.raftMode && <span className="block text-[11px]">กรณีทนทาน {Number.isFinite(calc.util_slide_n) ? (100 * calc.util_slide_n).toFixed(0) + '%' : '-'}
                                        {' '}{calc.util_slide_n <= 1 ? '(ผ่าน)' : '(เกิน)'}</span>}</div>
                                </div>
                                <div className="mt-1 text-[11px] text-indigo-700">
                                    ดูรายละเอียดการแบ่งแรงและการตรวจกำลังด้านข้างของเข็มในแท็บ &quot;แรงเสาเข็ม&quot;
                                </div>
                            </div>
                        )}
                    </StepBox>
                </div>
            );
            const TabBearing = () => (
                <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 animate-[fadeIn_0.3s_ease-in-out]">
                    <h3 className="font-bold text-lg text-slate-700 border-b pb-2">แรงอัดดินใต้ฐานราก (Soil Bearing Pressure)</h3>

                    <div className="bg-amber-50 text-amber-800 p-4 rounded-lg mb-6 text-sm font-medium border border-amber-200 shadow-sm flex items-start space-x-3 print:break-inside-avoid">
                        <svg className="w-6 h-6 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                        <div>
                            หากออกแบบโดยใช้ <strong>"ระบบเสาเข็ม"</strong> น้ำหนักและโมเมนต์ทั้งหมดควรถ่ายลงสู่เสาเข็ม การคำนวณหน้านี้ใช้ตรวจสอบกรณีวางบนดินเดิม
                        </div>
                    </div>

                    <div className="bg-sky-50 print:bg-white text-sky-800 print:text-slate-800 p-4 rounded-lg mb-6 text-sm font-medium grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-y-3 gap-x-4 border border-sky-100 print:border-slate-300 shadow-sm">
                        <div>B (กว้างฐาน) = {calc.B.toFixed(2)} ม.</div>
                        <div>L (ความยาวคิด) = {calc.L.toFixed(2)} ม.</div>
                        <div>q<Sub text="allow"/> = {base.q_allow} กก./ม.&sup2;</div>
                        <div className={calc.U > 0 ? 'text-rose-700 font-bold' : ''}>U (uplift) = {calc.U.toFixed(2)} กก.</div>
                    </div>

                    {LoadCaseTable()}

                    <StepBox title={`1. ตำแหน่งแรงลัพธ์และระยะเยื้องศูนย์ (กรณีวิกฤต: ${calc.govQ.label})`}>
                        <div className="grid md:grid-cols-2 gap-4">
                            <div>
                                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mb-2">
                                    <span className="overline text-lg leading-none">X</span>
                                    <span>=</span>
                                    <Fraction top={<span>(&Sigma;M<Sub text="R"/> - M<Sub text="U"/>) - &Sigma;M<Sub text="O"/></span>} bottom={<span>&Sigma;V - U</span>} /><Ref id="R11"/>
                                    <span>=</span>
                                    <Fraction top={`${calc.govQ.Mr.toFixed(2)} - ${calc.MO.toFixed(2)}`} bottom={calc.govQ.V.toFixed(2)} />
                                    <span className="font-bold">= {calc.X_bar.toFixed(3)} ม.</span>
                                </div>
                                <div className="flex items-center flex-wrap gap-x-2">
                                    <span>e = (B / 2) - <span className="overline">X</span></span>
                                    <span>= ({calc.B.toFixed(2)} / 2) - {calc.X_bar.toFixed(3)}</span>
                                    <span className="font-bold text-blue-600">= {calc.e.toFixed(3)} ม.</span>
                                </div>
                                <div className="mt-2 text-xs text-slate-500">
                                    e {calc.e >= 0 ? 'เป็นบวก \u2192 แรงลัพธ์ตกฝั่ง Toe หน่วยแรงสูงสุดอยู่ที่ Toe' : 'เป็นลบ \u2192 แรงลัพธ์ตกฝั่ง Heel หน่วยแรงสูงสุดอยู่ที่ Heel'}
                                </div>
                            </div>
                            <div className="bg-slate-100 p-3 rounded border border-slate-200">
                                <span className="font-semibold text-slate-700 block mb-1">กฎ Middle-Third (|e| &le; B/6)<Ref id="R13"/>:</span>
                                |e| = {calc.e === 0 ? '0.000' : Math.abs(calc.e).toFixed(3)} ม. เทียบกับ B/6 = {calc.B6.toFixed(3)} ม. <br/>
                                {calc.cases.map(c => (
                                    <div key={c.label} className="flex justify-between items-center border-b border-slate-200 py-0.5">
                                        <span>{c.label}: |e| = {Math.abs(c.e).toFixed(3)}</span>
                                        {c.inMid
                                            ? <span className="text-emerald-600 font-bold">อยู่ใน Middle-third</span>
                                            : <span className="text-rose-600 font-bold">หลุด Middle-third</span>}
                                    </div>
                                ))}
                                <div className="pt-1 font-bold">
                                    สรุป: {calc.okEcc
                                        ? <span className="text-emerald-600">ผ่านทั้งสองกรณี (หน่วยแรงกระจายเต็มหน้าฐาน)</span>
                                        : <span className="text-rose-600">ไม่ผ่าน &mdash; มีกรณีที่หน้าฐานสัมผัสดินเพียงบางส่วน</span>}
                                </div>
                                <div className="mt-2 text-xs text-slate-600 border-t border-slate-300 pt-2">
                                    ความยาวสัมผัสจริง B<Sub text="eff"/> = <strong>{calc.B_eff.toFixed(3)} ม.</strong>
                                    {' '}({calc.B > 0 ? (100 * calc.B_eff / calc.B).toFixed(0) : 0}% ของ B)
                                </div>
                            </div>
                        </div>
                    </StepBox>

                    <StepBox title="2. หน่วยแรงอัดใต้ฐานราก">
                        {!calc.bearingValid ? (
                            <div className="bg-rose-50 border-2 border-rose-300 text-rose-800 p-4 rounded font-semibold">
                                แรงลัพธ์ตกนอกหน้าฐานราก (<span className="overline">X</span> = {calc.X_bar.toFixed(3)} ม. ไม่อยู่ในช่วง 0 ถึง {calc.B.toFixed(2)} ม.)
                                <div className="font-normal text-sm mt-1">ไม่มีการกระจายแรงที่สมดุลได้ ฐานรากพลิกคว่ำ ต้องแก้ไขขนาดฐานหรือใช้เสาเข็ม</div>
                            </div>
                        ) : calc.bearingMode === 'trapezoid' ? (
                            <div>
                                <div className="text-xs bg-emerald-50 print:bg-transparent border border-emerald-200 text-emerald-900 rounded p-2 mb-3 leading-snug">
                                    <strong>[C3]</strong> แรงลัพธ์อยู่ใน Middle-third หน้าฐานสัมผัสดินเต็มความกว้าง ใช้การกระจายแบบสี่เหลี่ยมคางหมู
                                    และต้องใช้ <strong>|e|</strong> ในสูตร มิฉะนั้น q<Sub text="max"/>/q<Sub text="min"/> จะสลับกันเมื่อ e เป็นลบ
                                </div>
                                <div className="grid md:grid-cols-2 gap-6">
                                    <div>
                                        <div className="flex items-center flex-wrap gap-x-2 mb-2 text-rose-700 font-semibold">
                                            <span>q<Sub text="max"/> =</span>
                                            <Fraction top={<span>&Sigma;V - U</span>} bottom={<span>B &times; L</span>} />
                                            <span>&times; (1 +<Ref id="R12"/></span>
                                            <Fraction top={<span>6|e|</span>} bottom={<span>B</span>} />
                                            <span>)</span>
                                        </div>
                                        <div>
                                            = ({calc.govQ.V.toFixed(2)} / ({calc.B.toFixed(2)} &times; {calc.L.toFixed(2)})) &times; (1 + (6 &times; {Math.abs(calc.e).toFixed(3)} / {calc.B.toFixed(2)}))<br/>
                                            q<Sub text="max"/> = <strong className="text-lg text-rose-700">{calc.q_max.toFixed(2)} กก./ม.&sup2;</strong>
                                            <span className="text-xs text-slate-500"> (ที่ {calc.peakAt === 'toe' ? 'Toe' : 'Heel'})</span>
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center flex-wrap gap-x-2 mb-2 text-emerald-700 font-semibold">
                                            <span>q<Sub text="min"/> =</span>
                                            <Fraction top={<span>&Sigma;V - U</span>} bottom={<span>B &times; L</span>} />
                                            <span>&times; (1 -</span>
                                            <Fraction top={<span>6|e|</span>} bottom={<span>B</span>} />
                                            <span>)</span>
                                        </div>
                                        <div>
                                            = ({calc.govQ.V.toFixed(2)} / ({calc.B.toFixed(2)} &times; {calc.L.toFixed(2)})) &times; (1 - (6 &times; {Math.abs(calc.e).toFixed(3)} / {calc.B.toFixed(2)}))<br/>
                                            q<Sub text="min"/> = <strong className="text-lg text-emerald-700">{calc.q_min.toFixed(2)} กก./ม.&sup2;</strong>
                                            <span className="text-xs text-slate-500"> (ที่ {calc.peakAt === 'toe' ? 'Heel' : 'Toe'})</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div>
                                <div className="text-xs bg-rose-50 print:bg-transparent border border-rose-300 text-rose-900 rounded p-2 mb-3 leading-snug">
                                    <strong>[C2] หลุด Middle-third</strong> ดินรับแรงดึงไม่ได้ หน้าฐานจึงเปิดออกบางส่วน
                                    ต้องเปลี่ยนไปใช้การกระจายแบบ <strong>สามเหลี่ยม</strong> สูตรเชิงเส้นเดิม (1 &plusmn; 6e/B)
                                    จะให้ q<Sub text="max"/> ต่ำกว่าความจริงและให้ q<Sub text="min"/> ติดลบซึ่งเป็นไปไม่ได้
                                </div>
                                <div className="grid md:grid-cols-2 gap-6">
                                    <div>
                                        <div className="mb-2 text-slate-700">
                                            ระยะจากขอบที่รับแรงสูงสุดถึงแนวแรงลัพธ์:<br/>
                                            a = {calc.peakAt === 'toe' ? <span><span className="overline">X</span> = {calc.X_bar.toFixed(3)}</span> : <span>B - <span className="overline">X</span> = {(calc.B - calc.X_bar).toFixed(3)}</span>} ม.
                                        </div>
                                        <div className="mb-2 text-slate-700">
                                            ความยาวสัมผัส B<Sub text="eff"/> = 3a = <strong>{calc.B_eff.toFixed(3)} ม.</strong>
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center flex-wrap gap-x-2 mb-2 text-rose-700 font-semibold">
                                            <span>q<Sub text="max"/> =</span>
                                            <Fraction top={<span>2 &times; (&Sigma;V - U)</span>} bottom={<span>3 &times; a &times; L</span>} /><Ref id="R14"/>
                                        </div>
                                        <div>
                                            = (2 &times; {calc.govQ.V.toFixed(2)}) / (3 &times; {(calc.B_eff / 3).toFixed(3)} &times; {calc.L.toFixed(2)})<br/>
                                            q<Sub text="max"/> = <strong className="text-lg text-rose-700">{calc.q_max.toFixed(2)} กก./ม.&sup2;</strong>
                                            <span className="text-xs text-slate-500"> (ที่ {calc.peakAt === 'toe' ? 'Toe' : 'Heel'})</span>
                                        </div>
                                        <div className="mt-2">q<Sub text="min"/> = <strong className="text-emerald-700">0</strong> (หน้าฐานเปิด ไม่สัมผัสดิน)</div>
                                    </div>
                                </div>
                            </div>
                        )}
                        <div className="mt-4 p-3 bg-slate-50 text-slate-700 rounded border border-slate-200">
                            <strong>ตรวจสอบกำลังรับน้ำหนักดินเดิม:</strong> q<Sub text="max"/> ({fmt(calc.q_max, 0)}) {calc.okBearQ
                                ? <span className="text-emerald-600 font-bold">&le; q<Sub text="allow"/> ({base.q_allow}) ผ่านเกณฑ์</span>
                                : <span className="text-rose-600 font-bold">{">"} q<Sub text="allow"/> ({base.q_allow}) ไม่ผ่านเกณฑ์! ควรขยายฐานหรือใช้เสาเข็ม</span>}
                        </div>
                    </StepBox>

                    <StepBox title={`3. กำลังแบกทานเมื่อแรงเยื้องศูนย์และเอียง (กรณีวิกฤต: ${calc.govIncl.label})`}>
                        {!calc.inclOn ? (
                            <div className="text-slate-600">
                                ไม่ได้ตรวจข้อนี้ (ตั้งค่าแบบเดิมไว้ในหัวข้อ 3 ของสมมติฐาน) ความกว้างประสิทธิผล B&prime; = B - 2|e| = {Math.max(0, calc.govIncl.B_p).toFixed(3)} ม.<Ref id="R15"/>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <div>มุมแรงลัพธ์ &theta; = atan(&Sigma;P / &Sigma;V สุทธิ) = atan({calc.sumP.toFixed(0)} / {calc.govIncl.V.toFixed(0)}) = <strong>{calc.govIncl.theta.toFixed(2)}&deg;</strong></div>
                                <div>
                                    {calc.govIncl.inclMode === 'gamma'
                                        ? <span>i<Sub text={'\u03B3'}/> = (1 - &theta;/&phi;<Sub text="base"/>)&sup2; = (1 - {calc.govIncl.theta.toFixed(2)}/{soil.phi_base})&sup2; = <strong>{calc.govIncl.i_b.toFixed(3)}</strong></span>
                                        : <span>i<Sub text="q"/> = (1 - &theta;/90&deg;)&sup2; = (1 - {calc.govIncl.theta.toFixed(2)}/90)&sup2; = <strong>{calc.govIncl.i_b.toFixed(3)}</strong></span>}
                                    <Ref id="R32"/>
                                </div>
                                <div>B&prime; = B - 2|e| = {calc.B.toFixed(2)} - 2 &times; {calc.govIncl.absE.toFixed(3)} = <strong>{calc.govIncl.B_p.toFixed(3)} ม.</strong><Ref id="R15"/></div>
                                <div>q&prime; = &Sigma;V / (B&prime; &times; L) = {calc.govIncl.V.toFixed(0)} / ({calc.govIncl.B_p.toFixed(3)} &times; {calc.L.toFixed(2)}) = <strong>{fmt(calc.govIncl.q_eff, 0)} กก./ม.&sup2;</strong></div>
                                <div>i &times; q<Sub text="allow"/> = {calc.govIncl.i_b.toFixed(3)} &times; {base.q_allow} = <strong>{fmt(calc.govIncl.q_lim, 0)} กก./ม.&sup2;</strong></div>
                                <div className="mt-2 p-3 bg-slate-50 text-slate-700 rounded border border-slate-200">
                                    <strong>สรุป:</strong> q&prime; ({fmt(calc.govIncl.q_eff, 0)}) {calc.okIncl
                                        ? <span className="text-emerald-600 font-bold">&le; i &times; q<Sub text="allow"/> ({fmt(calc.govIncl.q_lim, 0)}) ผ่านเกณฑ์</span>
                                        : <span className="text-rose-600 font-bold">{">"} i &times; q<Sub text="allow"/> ({fmt(calc.govIncl.q_lim, 0)}) ไม่ผ่านเกณฑ์! ควรขยายฐาน ลดแรงผลัก หรือใช้เสาเข็ม</span>}
                                </div>
                                <div className="text-xs text-slate-500">
                                    q<Sub text="allow"/> ที่กรอกถือเป็นค่าสำหรับแรงตั้งฉากที่ไม่เยื้องศูนย์ จึงคูณด้วยตัวลดแรงเอียง i และใช้หน่วยแรงเฉลี่ยบน B&prime; ตามแนว Meyerhof
                                    ถ้ามีผลเจาะสำรวจ ควรคำนวณ q<Sub text="ult"/> ด้วย B&prime; และตัวคูณครบชุด (ความลึก รูปร่าง) แทน
                                </div>
                            </div>
                        )}
                    </StepBox>
                </div>
            );
            const TabPiles = () => {
                if (!pile.usePiles) {
                    return (
                        <div className="bg-white p-12 rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center text-center print:hidden">
                            <svg className="w-20 h-20 text-slate-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 002-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
                            <h3 className="text-xl font-bold text-slate-600 mb-2">ยังไม่ได้เปิดใช้งานระบบเสาเข็ม</h3>
                            <p className="text-slate-500">กรุณาไปที่แท็บ "พารามิเตอร์ (Inputs)" และติ๊กเลือก "ระบบฐานรากเสาเข็ม"</p>
                        </div>
                    );
                }
                const sComp  = checkResult(Math.max(0, ...calc.pile_results.map(p => p.p_comp)),
                                           Math.max(0, ...calc.pile_results.map(p => p.n_comp)),
                                           pile.allowComp, pile.allowComp * calc.robustF, calc.raftMode);
                const sTen   = checkResult(Math.abs(Math.min(0, ...calc.pile_results.map(p => p.p_ten))),
                                           Math.abs(Math.min(0, ...calc.pile_results.map(p => p.n_ten))),
                                           pile.allowTen, pile.allowTen * calc.robustF, calc.raftMode);
                const sShear = checkResult(calc.V_shear_pile, calc.V_shear_pile_n,
                                           calc.shearCap, calc.shearCap * calc.robustF, calc.raftMode);
                if (calc.N_piles === 0 || !calc.pc1) {
                    return (
                        <div className="bg-white p-12 rounded-xl border border-slate-200 shadow-sm text-center text-slate-500 print:break-inside-avoid">
                            ยังไม่ได้กำหนดตำแหน่งแถวเสาเข็ม กรุณาเพิ่มอย่างน้อย 1 แถวในแท็บพารามิเตอร์
                        </div>
                    );
                }
                const pcs = [calc.pc1, calc.pc2];
                const stabilityFails = !calc.okOT || !calc.okSlide;

                return (
                    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6 animate-[fadeIn_0.3s_ease-in-out]">
                        <h3 className="font-bold text-lg text-indigo-800 border-b border-indigo-100 pb-2">คำนวณแรงปฏิกิริยาในเสาเข็ม (Pile Reactions)</h3>

                        {/* ═══ [PR] แผงสรุปโหมด Piled Raft ═══ */}
                        {pile.designMode === 'raft' && (
                            <div className={`p-4 rounded-lg text-sm print:break-inside-avoid border-2 ${calc.okRaftContact && calc.okRaftSolve ? 'bg-indigo-50 border-indigo-300 text-indigo-900' : 'bg-rose-50 border-rose-300 text-rose-900'}`}>
                                <div className="font-bold mb-2">โหมด Piled Raft &mdash; แบ่งแรงด้วยความแข็ง ไม่ใช่กำลัง<Ref id="R19"/></div>
                                <div className="text-[13px] leading-snug">
                                    ฐานรากถือเป็นแผ่นแกร่ง การเคลื่อนตัว w(x) = w<Sub text="0"/> + &theta;&middot;x
                                    แก้ระบบสมการ 2&times;2 จากสมดุลแรงและโมเมนต์ พร้อมวนซ้ำตัดช่วงที่ดินจะต้องรับแรงดึงออก
                                    ส่วนแบ่งแรงจึงเป็นผลลัพธ์ ไม่ใช่สมมติฐาน
                                </div>
                                {!calc.okRaftContact && (
                                    <div className="mt-3 bg-rose-100 border border-rose-400 rounded p-2 font-bold text-[13px]">
                                        ยังไม่ได้ยืนยันว่าฐานรากสัมผัสดินตลอดอายุใช้งาน &mdash; ผลการตรวจสอบยังถือว่าไม่ผ่าน
                                        ให้ติ๊กยืนยันในแท็บพารามิเตอร์ หรือเปลี่ยนไปใช้โหมด Full Load
                                    </div>
                                )}
                                {!calc.okRaftSolve && (
                                    <div className="mt-3 bg-rose-100 border border-rose-400 rounded p-2 font-bold text-[13px]">
                                        แก้สมการไม่สำเร็จ ตรวจว่ากรอกการทรุดตัวของเข็มและของดินเป็นค่าที่มากกว่าศูนย์
                                    </div>
                                )}
                                {stabilityFails && (
                                    <div className="mt-3 bg-amber-100 border border-amber-400 text-amber-900 rounded p-2 text-[13px]">
                                        หมายเหตุ: F.S. พลิกคว่ำ/ลื่นไถล ของกรณีวางบนดินเดิมไม่ผ่าน แต่ค่าเหล่านั้นไม่ใช่กลไกวิบัติของฐานรากเสาเข็ม
                                        ให้ดูผลของเสาเข็มด้านล่างเป็นเกณฑ์แทน
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="bg-indigo-50 print:bg-white text-indigo-900 print:text-slate-800 p-4 rounded-lg text-sm font-medium border border-indigo-100 print:border-slate-300 shadow-sm">
                            <div className="mb-2 font-bold">สมมติฐาน: {pile.designMode === 'full' ? 'Full Load (Elastic Center)' : 'Piled Raft (ดิน+เสาเข็มร่วมกัน)'} &nbsp;|&nbsp; ช่วงเสาเข็ม S<Sub text="L"/> = {pile.spacingL} ม. &nbsp;|&nbsp; N = {calc.N_piles} แถว</div>
                            <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3">
                                <div>X<Sub text="CG เสาเข็ม"/> = {calc.x_cg_pile.toFixed(3)} ม.</div>
                                <div>&Sigma;d&sup2; = {calc.sum_d2.toFixed(4)} ม.&sup2;</div>
                                <div>&Sigma;P ต่อช่วง = {((calc.sumP / calc.L) * pile.spacingL).toFixed(0)} กก.</div>
                            </div>
                        </div>

                        {/* ═══════════ ขั้นที่ 1 ═══════════ */}
                        <StepBox title="ขั้นที่ 1 — แรงลัพธ์ที่ฐานรากต้องรองรับ">
                            <div className="text-xs bg-slate-100 print:bg-transparent border border-slate-200 rounded p-2 mb-3 leading-snug">
                                แปลงแรงต่อความยาว 1 เมตร ให้เป็นแรงต่อ 1 ช่วงเสาเข็ม โดยคูณด้วย S<Sub text="L"/> = {pile.spacingL} ม.
                                {calc.U > 0 && <span> &nbsp;ค่า &Sigma;V นี้หักแรงดันน้ำยกใต้ฐาน U = {calc.U.toFixed(0)} {calc.L === 1 ? 'กก./ม.' : 'กก. (ต่อความยาว L = ' + calc.L + ' ม.)'} ไปแล้ว</span>}
                                &nbsp;โมเมนต์ M<Sub text="toe"/> = V &times; <span className="overline">X</span> เพราะแนวแรงลัพธ์ตัดผ่านระดับก้นฐานที่ระยะ <span className="overline">X</span> จาก Toe
                            </div>
                            <table className="w-full text-left border-collapse text-sm print:text-xs">
                                <thead>
                                    <tr className="border-b border-slate-300 text-slate-600">
                                        <th className="py-2">กรณี</th>
                                        <th>&Sigma;V สุทธิ ({calc.L === 1 ? 'กก./ม.' : 'กก./' + calc.L + ' ม.'})</th>
                                        <th>V<Sub text="กลุ่ม"/> (กก.)</th>
                                        <th><span className="overline">X</span> (ม.)</th>
                                        <th>M<Sub text="toe"/> (กก.-ม.)</th>
                                        <th>P<Sub text="กลุ่ม"/> (กก.)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[calc.pc1, calc.pc2].map((pc, k) => (
                                        <tr key={pc.label} className="border-b border-slate-100">
                                            <td className="py-2 font-semibold">{pc.label}</td>
                                            <td>{(k === 0 ? calc.LC1.V : calc.LC2.V).toFixed(0)}</td>
                                            <td className="font-semibold">{pc.V_grp.toFixed(0)}</td>
                                            <td>{pc.X_bar.toFixed(3)}</td>
                                            <td>{(pc.V_grp * pc.X_bar).toFixed(0)}</td>
                                            <td>{pc.P_grp.toFixed(0)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </StepBox>

                        {/* ═══════════ ขั้นที่ 2 ═══════════ */}
                        {calc.raftMode ? (
                            <StepBox title="ขั้นที่ 2 — ความแข็งของดินและเสาเข็ม">
                                <div className="text-xs bg-indigo-50 print:bg-transparent border border-indigo-200 text-indigo-900 rounded p-2 mb-3 leading-snug">
                                    ส่วนแบ่งแรงถูกกำหนดโดย <strong>ความแข็ง</strong> ไม่ใช่กำลัง จึงต้องแปลงการทรุดตัวที่กรอกไว้ให้เป็นค่าความแข็งก่อน
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
                                    <div className="bg-white print:bg-transparent p-3 rounded border border-slate-200">
                                        <div className="font-semibold text-slate-700 border-b pb-1 mb-2">ดินใต้ฐานราก</div>
                                        <div className="text-slate-600">k<Sub text="s"/> = q<Sub text="allow"/> &divide; s<Sub text="soil"/><Ref id="J3"/></div>
                                        <div className="text-slate-600">= {base.q_allow} &divide; {(raft.sSoil / 1000).toFixed(4)} ม.</div>
                                        <div className="font-bold text-indigo-700 mt-1">= {calc.ks_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })} กก./ม.&sup3;</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-3 rounded border border-slate-200">
                                        <div className="font-semibold text-slate-700 border-b pb-1 mb-2">เสาเข็ม 1 ต้น</div>
                                        <div className="text-slate-600">K<Sub text="pile"/> = P<Sub text="ใช้งาน"/> &divide; s<Sub text="pile"/><Ref id="R18"/></div>
                                        <div className="text-slate-600">= {pile.allowComp} &divide; {(raft.sPile / 1000).toFixed(4)} ม.</div>
                                        <div className="font-bold text-indigo-700 mt-1">= {calc.Kp_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })} กก./ม.</div>
                                    </div>
                                </div>
                                <div className="mt-3 text-xs text-slate-600 bg-slate-100 print:bg-transparent p-2 rounded">
                                    เทียบต่อความกว้างฐานเท่ากัน: กลุ่มเสาเข็ม {calc.N_piles} ต้น มีความแข็งรวม {(calc.N_piles * calc.Kp_raft).toLocaleString(undefined, { maximumFractionDigits: 0 })} กก./ม.
                                    ส่วนดินใต้ฐานทั้งผืน {(calc.ks_raft * calc.B * pile.spacingL).toLocaleString(undefined, { maximumFractionDigits: 0 })} กก./ม.
                                    &nbsp;&rarr; เสาเข็มแข็งกว่า <strong>{((calc.N_piles * calc.Kp_raft) / Math.max(1, calc.ks_raft * calc.B * pile.spacingL)).toFixed(1)} เท่า</strong>
                                    &nbsp;นี่คือเหตุผลที่เสาเข็มดึงแรงไปเกือบทั้งหมด
                                </div>
                            </StepBox>
                        ) : (
                            <StepBox title="ขั้นที่ 2 — โมเมนต์รอบจุดศูนย์ถ่วงกลุ่มเสาเข็ม">
                                <div className="text-xs bg-slate-100 print:bg-transparent border border-slate-200 rounded p-2 mb-3 leading-snug">
                                    สูตรกระจายแรง P = V/N &plusmn; M&middot;d/&Sigma;d&sup2; ต้องใช้โมเมนต์ที่อ้างอิง <strong>CG กลุ่มเสาเข็ม</strong> เท่านั้น
                                    จึงต้องย้ายจุดอ้างอิงจาก Toe มาที่ CG ก่อน
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-3 text-sm mb-3">
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-xs text-slate-500">X<Sub text="CG"/></div>
                                        <div className="font-bold">{calc.x_cg_pile.toFixed(3)} ม.</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-xs text-slate-500">&Sigma;d&sup2;</div>
                                        <div className="font-bold">{calc.sum_d2.toFixed(4)} ม.&sup2;</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-xs text-slate-500">e<Sub text="p"/> = X<Sub text="CG"/> - <span className="overline">X</span></div>
                                        <div className="font-bold">{(calc.x_cg_pile - calc.govPile.X_bar).toFixed(3)} ม.</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-xs text-slate-500">M<Sub text="CG"/> = V &times; e<Sub text="p"/></div>
                                        <div className="font-bold">{calc.govPile.M_grp.toFixed(0)}</div>
                                    </div>
                                </div>
                                <div className="text-xs text-slate-500">
                                    M<Sub text="CG"/> เป็นบวก แปลว่าแรงลัพธ์ตกฝั่ง Toe ของ CG เสาเข็ม แถวหน้าจึงรับแรงกดมากกว่าแถวหลัง
                                </div>
                            </StepBox>
                        )}

                        {/* ═══════════ ขั้นที่ 3 ═══════════ */}
                        {calc.raftMode && calc.raftS ? (
                            <StepBox title="ขั้นที่ 3 — แก้สมการความเข้ากันได้ของการเคลื่อนตัว">
                                {(() => {
                                    const S = calc.raftS, st = S.steps;
                                    if (!st) return <div className="text-rose-600">ไม่มีข้อมูลขั้นตอนการแก้สมการ</div>;
                                    const f6 = (v) => Number.isFinite(v) ? v.toFixed(6) : '-';
                                    return (
                                        <div>
                                            <CalcBlock title="3.1 ประกาศตัวแปร">
                                                <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-x-6 text-xs text-slate-600">
                                                    <div className="py-0.5">w(x) = การทรุดตัวของฐานที่ตำแหน่ง x (ม.)</div>
                                                    <div className="py-0.5">w<Sub text="0"/> = การทรุดตัวที่ Toe &mdash; <strong>ตัวไม่ทราบค่าที่ 1</strong></div>
                                                    <div className="py-0.5">&theta; = การหมุนของฐานราก (rad) &mdash; <strong>ตัวไม่ทราบค่าที่ 2</strong></div>
                                                    <div className="py-0.5">k<Sub text="s"/> = {num(calc.ks_raft)} กก./ม.&sup3; (จากขั้นที่ 2)</div>
                                                    <div className="py-0.5">K<Sub text="p"/> = {num(calc.Kp_raft)} กก./ม. ต่อเข็ม 1 ต้น (จากขั้นที่ 2)</div>
                                                    <div className="py-0.5">S<Sub text="L"/> = {pile.spacingL} ม. &nbsp;|&nbsp; B = {calc.B.toFixed(2)} ม. &nbsp;|&nbsp; N = {calc.N_piles} ต้น</div>
                                                    <div className="py-0.5">x<Sub text="i"/> = {pileRows.map(x => x.toFixed(2)).join(', ')} ม. (ตำแหน่งเสาเข็ม)</div>
                                                    <div className="py-0.5">V = {num(st.Vg, 1)} กก. &nbsp;|&nbsp; M<Sub text="toe"/> = {num(st.Mg, 1)} กก.-ม. (จากขั้นที่ 1 แถว <strong>{calc.raftGov.label}</strong>)</div>
                                                </div>
                                            </CalcBlock>

                                            <CalcBlock title="3.2 กำหนดสมการ">
                                                <div className="font-mono text-xs text-slate-700 space-y-1">
                                                    <div>w(x) = w<Sub text="0"/> + &theta;&middot;x &nbsp; (ฐานรากแกร่ง การทรุดตัวจึงเป็นเส้นตรง)</div>
                                                    <div>สมดุลแรง: k<Sub text="s"/>&middot;S<Sub text="L"/>&middot;&int;<Sub text="a..b"/> w dx + &Sigma; K<Sub text="p"/>&middot;w(x<Sub text="i"/>) = V<Ref id="R17"/></div>
                                                    <div>สมดุลโมเมนต์รอบ Toe: k<Sub text="s"/>&middot;S<Sub text="L"/>&middot;&int;<Sub text="a..b"/> w&middot;x dx + &Sigma; K<Sub text="p"/>&middot;w(x<Sub text="i"/>)&middot;x<Sub text="i"/> = M</div>
                                                    <div className="pt-1 border-t border-slate-200">จัดรูปได้ระบบเชิงเส้น 2&times;2:</div>
                                                    <div>&nbsp;&nbsp;A<Sub text="11"/>&middot;w<Sub text="0"/> + A<Sub text="12"/>&middot;&theta; = V</div>
                                                    <div>&nbsp;&nbsp;A<Sub text="12"/>&middot;w<Sub text="0"/> + A<Sub text="22"/>&middot;&theta; = M</div>
                                                </div>
                                            </CalcBlock>

                                            <CalcBlock title="3.3 แทนค่าหาสัมประสิทธิ์ — ส่วนของดิน">
                                                <CalcLine label={<span>S<Sub text="0"/></span>}
                                                    eq={<span>k<Sub text="s"/> &times; S<Sub text="L"/> &times; (b - a)</span>}
                                                    sub={`${num(calc.ks_raft)} × ${pile.spacingL} × (${st.b.toFixed(3)} − ${st.a.toFixed(3)})`}
                                                    result={num(st.S0, 0)} />
                                                <CalcLine label={<span>S<Sub text="1"/></span>}
                                                    eq={<span>k<Sub text="s"/> &times; S<Sub text="L"/> &times; (b&sup2; - a&sup2;) / 2</span>}
                                                    sub={`${num(calc.ks_raft)} × ${pile.spacingL} × (${(st.b * st.b).toFixed(4)} − ${(st.a * st.a).toFixed(4)}) / 2`}
                                                    result={num(st.S1, 0)} />
                                                <CalcLine label={<span>S<Sub text="2"/></span>}
                                                    eq={<span>k<Sub text="s"/> &times; S<Sub text="L"/> &times; (b&sup3; - a&sup3;) / 3</span>}
                                                    sub={`${num(calc.ks_raft)} × ${pile.spacingL} × (${(st.b * st.b * st.b).toFixed(4)} − ${(st.a * st.a * st.a).toFixed(4)}) / 3`}
                                                    result={num(st.S2, 0)} />
                                            </CalcBlock>

                                            <CalcBlock title="3.4 แทนค่าหาสัมประสิทธิ์ — ส่วนของเสาเข็ม">
                                                <CalcLine label={<span>&Sigma;K<Sub text="p"/></span>}
                                                    eq={<span>N &times; K<Sub text="p"/></span>}
                                                    sub={`${calc.N_piles} × ${num(calc.Kp_raft)}`}
                                                    result={num(st.SKp, 0)} />
                                                <CalcLine label={<span>&Sigma;K<Sub text="p"/>&middot;x<Sub text="i"/></span>}
                                                    eq={<span>K<Sub text="p"/> &times; &Sigma;x<Sub text="i"/></span>}
                                                    sub={`${num(calc.Kp_raft)} × (${pileRows.map(x => x.toFixed(2)).join(' + ')})`}
                                                    result={num(st.SKx, 0)} />
                                                <CalcLine label={<span>&Sigma;K<Sub text="p"/>&middot;x<Sub text="i"/>&sup2;</span>}
                                                    eq={<span>K<Sub text="p"/> &times; &Sigma;x<Sub text="i"/>&sup2;</span>}
                                                    sub={`${num(calc.Kp_raft)} × (${pileRows.map(x => (x * x).toFixed(3)).join(' + ')})`}
                                                    result={num(st.SKx2, 0)} />
                                            </CalcBlock>

                                            <CalcBlock title="3.5 ประกอบเมทริกซ์สัมประสิทธิ์">
                                                <CalcLine label={<span>A<Sub text="11"/></span>} eq={<span>S<Sub text="0"/> + &Sigma;K<Sub text="p"/></span>}
                                                    sub={`${num(st.S0)} + ${num(st.SKp)}`} result={num(st.A11, 0)} />
                                                <CalcLine label={<span>A<Sub text="12"/></span>} eq={<span>S<Sub text="1"/> + &Sigma;K<Sub text="p"/>&middot;x<Sub text="i"/></span>}
                                                    sub={`${num(st.S1)} + ${num(st.SKx)}`} result={num(st.A12, 0)} />
                                                <CalcLine label={<span>A<Sub text="22"/></span>} eq={<span>S<Sub text="2"/> + &Sigma;K<Sub text="p"/>&middot;x<Sub text="i"/>&sup2;</span>}
                                                    sub={`${num(st.S2)} + ${num(st.SKx2)}`} result={num(st.A22, 0)} />
                                            </CalcBlock>

                                            <CalcBlock title="3.6 แก้ระบบสมการด้วยกฎของคราเมอร์" tone="result">
                                                <CalcLine label="det"
                                                    eq={<span>A<Sub text="11"/>&middot;A<Sub text="22"/> - A<Sub text="12"/>&sup2;</span>}
                                                    sub={`(${num(st.A11)} × ${num(st.A22)}) − ${num(st.A12)}²`}
                                                    result={st.det.toExponential(4)} />
                                                <CalcLine label={<span>w<Sub text="0"/></span>}
                                                    eq={<span>(V&middot;A<Sub text="22"/> - A<Sub text="12"/>&middot;M) / det</span>}
                                                    sub={`(${num(st.Vg, 1)} × ${num(st.A22)} − ${num(st.A12)} × ${num(st.Mg, 1)}) ÷ ${st.det.toExponential(4)}`}
                                                    result={f6(S.w0)} unit="ม." note={`= ${(S.w0 * 1000).toFixed(4)} มม. (การทรุดตัวที่ Toe)`} />
                                                <CalcLine label={<span>&theta;</span>}
                                                    eq={<span>(A<Sub text="11"/>&middot;M - A<Sub text="12"/>&middot;V) / det</span>}
                                                    sub={`(${num(st.A11)} × ${num(st.Mg, 1)} − ${num(st.A12)} × ${num(st.Vg, 1)}) ÷ ${st.det.toExponential(4)}`}
                                                    result={S.th.toExponential(4)} unit="rad"
                                                    note={Math.abs(S.th) > 1e-12 ? `= 1/${Math.round(1 / Math.abs(S.th)).toLocaleString()} ${S.th < 0 ? '(ทรุดมากที่ Toe)' : '(ทรุดมากที่ Heel)'}` : ''} />
                                            </CalcBlock>

                                            <CalcBlock title="3.7 ตรวจเงื่อนไขดินรับแรงดึงไม่ได้">
                                                <CalcLine label="w ที่ x = 0"
                                                    eq={<span>w<Sub text="0"/> + &theta;&middot;0</span>}
                                                    sub={`${f6(S.w0)} + (${S.th.toExponential(3)} × 0)`}
                                                    result={(S.wAt(0) * 1000).toFixed(4)} unit="มม." />
                                                <CalcLine label={`w ที่ x = ${calc.B.toFixed(2)}`}
                                                    eq={<span>w<Sub text="0"/> + &theta;&middot;B</span>}
                                                    sub={`${f6(S.w0)} + (${S.th.toExponential(3)} × ${calc.B.toFixed(2)})`}
                                                    result={(S.wAt(calc.B) * 1000).toFixed(4)} unit="มม." />
                                                <div className={`mt-2 p-2 rounded text-xs leading-snug ${S.contact >= 0.999 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-900 border border-amber-200'} print:bg-transparent`}>
                                                    {S.contact >= 0.999
                                                        ? <span>w เป็นบวกทั้งสองขอบ &rarr; <strong>ดินสัมผัสฐานเต็มความกว้าง</strong> ไม่ต้องวนซ้ำ (แก้สมการ {S.nIter} รอบ)</span>
                                                        : <span>w ติดลบที่ขอบด้านหนึ่ง &rarr; ตัดช่วงที่ดินต้องรับแรงดึงออก แล้วแก้สมการใหม่
                                                            <strong> วนซ้ำ {S.nIter} รอบ</strong> จนได้ช่วงสัมผัส x = {S.a.toFixed(3)} ถึง {S.b.toFixed(3)} ม.
                                                            ({(100 * S.contact).toFixed(0)}% ของ B)</span>}
                                                </div>
                                            </CalcBlock>
                                        </div>
                                    );
                                })()}
                            </StepBox>
                        ) : (
                            <StepBox title="ขั้นที่ 3 — สูตรกระจายแรง (Elastic Center)">
                                <div className="bg-slate-50 print:bg-transparent p-3 rounded-lg border border-slate-200 text-sm print:border-none print:p-0">
                                    <span className="font-mono bg-white print:bg-transparent px-2 py-1 rounded border border-slate-200 inline-block">
                                        P<Sub text="i"/> = (V<Sub text="กลุ่ม"/> / N) + (M<Sub text="CG"/> &times; d<Sub text="i"/>) / &Sigma;d&sup2; &nbsp;;&nbsp; d<Sub text="i"/> = X<Sub text="CG"/> - x<Sub text="i"/><Ref id="R16"/>
                                    </span>
                                </div>
                                <div className="mt-2 text-xs text-slate-500">
                                    ถือว่าฐานรากแกร่งและเสาเข็มทุกต้นมีความแข็งเท่ากัน ดินใต้ฐานไม่รับแรงกดเลย
                                </div>
                            </StepBox>
                        )}

                        {/* ═══════════ ขั้นที่ 4 ═══════════ */}
                        <StepBox title="ขั้นที่ 4 — การแบ่งแรงแนวดิ่ง: ดินรับเท่าไร เสาเข็มรับเท่าไร">
                            {calc.raftMode && calc.raftS ? (
                                <div>
                                    <div className="text-xs bg-emerald-50 print:bg-transparent border border-emerald-200 text-emerald-900 rounded p-2 mb-4 leading-snug">
                                        แรงในเข็มได้จาก <strong>P<Sub text="i"/> = K<Sub text="pile"/> &times; w(x<Sub text="i"/>)</strong> โดยตรง
                                        ไม่ได้เอา V ลบส่วนที่ดินรับแล้วหารเฉลี่ย เพราะสปริงดินเปลี่ยนการหมุน &theta; ของฐานด้วย
                                        สัดส่วนแรงระหว่างแถวจึงเปลี่ยนไปด้วย ไม่ใช่แค่ลดลงเท่า ๆ กัน
                                    </div>

                                    {/* ── 4.1 แรงที่ดินรับ ── */}
                                    <h5 className="font-bold text-slate-700 text-sm mb-2 mt-1">4.1 แรงกดที่ดินใต้ฐานรับ &mdash; แสดงรายละเอียดของ {calc.raftGov.label} (ทรุดตัวมากที่สุด)</h5>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs mb-4">
                                        <tbody>
                                            <tr className="border-b border-slate-200">
                                                <td className="py-1.5 text-slate-600">ช่วงที่ดินสัมผัสฐาน</td>
                                                <td className="text-slate-500 text-xs">x = {calc.raftS.a.toFixed(3)} ถึง {calc.raftS.b.toFixed(3)} ม.</td>
                                                <td className="text-right font-semibold">ยาว {(calc.raftS.b - calc.raftS.a).toFixed(3)} ม.</td>
                                            </tr>
                                            <tr className="border-b border-slate-200">
                                                <td className="py-1.5 text-slate-600">การทรุดตัวที่ขอบซ้าย</td>
                                                <td className="text-slate-500 text-xs">w({calc.raftS.a.toFixed(2)}) = w<Sub text="0"/> + &theta;&middot;x</td>
                                                <td className="text-right">{(calc.raftS.wAt(calc.raftS.a) * 1000).toFixed(4)} มม.</td>
                                            </tr>
                                            <tr className="border-b border-slate-200">
                                                <td className="py-1.5 text-slate-600">การทรุดตัวที่ขอบขวา</td>
                                                <td className="text-slate-500 text-xs">w({calc.raftS.b.toFixed(2)}) = w<Sub text="0"/> + &theta;&middot;x</td>
                                                <td className="text-right">{(calc.raftS.wAt(calc.raftS.b) * 1000).toFixed(4)} มม.</td>
                                            </tr>
                                            <tr className="border-b border-slate-200">
                                                <td className="py-1.5 text-slate-600">แรงกดที่ขอบซ้าย</td>
                                                <td className="text-slate-500 text-xs">q<Sub text="a"/> = k<Sub text="s"/> &times; w = {calc.ks_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })} &times; {calc.raftS.wAt(calc.raftS.a).toFixed(6)}</td>
                                                <td className="text-right">{calc.raftS.q_a.toFixed(1)} กก./ม.&sup2;</td>
                                            </tr>
                                            <tr className="border-b border-slate-200">
                                                <td className="py-1.5 text-slate-600">แรงกดที่ขอบขวา</td>
                                                <td className="text-slate-500 text-xs">q<Sub text="b"/> = k<Sub text="s"/> &times; w = {calc.ks_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })} &times; {calc.raftS.wAt(calc.raftS.b).toFixed(6)}</td>
                                                <td className="text-right">{calc.raftS.q_b.toFixed(1)} กก./ม.&sup2;</td>
                                            </tr>
                                            <tr className="bg-emerald-50 print:bg-transparent font-bold text-emerald-800">
                                                <td className="py-2">แรงที่ดินรับ F<Sub text="soil"/></td>
                                                <td className="text-xs font-normal text-slate-600">
                                                    &frac12;(q<Sub text="a"/> + q<Sub text="b"/>) &times; ความยาวสัมผัส &times; S<Sub text="L"/>
                                                    {' '}= &frac12;({calc.raftS.q_a.toFixed(1)} + {calc.raftS.q_b.toFixed(1)}) &times; {(calc.raftS.b - calc.raftS.a).toFixed(3)} &times; {pile.spacingL}
                                                </td>
                                                <td className="text-right">{calc.raftS.Fs.toFixed(1)} กก.</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    {/* ตาราง F_soil ของทุกกรณีบรรทุก เพื่อให้ข้ออื่นอ้างอิงย้อนกลับได้ */}
                                    <div className="text-xs font-bold text-slate-600 mb-1 mt-3">F<Sub text="soil"/> ของทุกกรณีบรรทุก</div>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs mb-3">
                                        <thead>
                                            <tr className="border-b border-slate-300 text-slate-600">
                                                <th className="py-1.5">กรณี</th>
                                                <th className="text-right">V<Sub text="กลุ่ม"/> (กก.)</th>
                                                <th className="text-right">q<Sub text="a"/></th>
                                                <th className="text-right">q<Sub text="b"/></th>
                                                <th className="text-right">F<Sub text="soil"/> (กก.)</th>
                                                <th className="text-right">ทรุดสูงสุด</th>
                                                <th>ใช้ในข้อ</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[calc.pc1, calc.pc2].map(pc => {
                                                const usedIn = [];
                                                if (pc.label === calc.raftGov.label) usedIn.push('4.1, 4.3');
                                                if (pc.label === calc.fricGov.label) usedIn.push('6');
                                                return (
                                                    <tr key={pc.label} className={`border-b border-slate-100 ${usedIn.length ? '' : 'text-slate-400'}`}>
                                                        <td className="py-1.5 font-semibold">{pc.label}</td>
                                                        <td className="text-right">{pc.V_grp.toFixed(0)}</td>
                                                        <td className="text-right">{pc.soil.q_a.toFixed(1)}</td>
                                                        <td className="text-right">{pc.soil.q_b.toFixed(1)}</td>
                                                        <td className="text-right font-bold text-emerald-800">{pc.soil.Fs.toFixed(1)}</td>
                                                        <td className="text-right">{(pc.soil.w_max * 1000).toFixed(3)} มม.</td>
                                                        <td className="text-xs text-slate-500">{usedIn.join(' และ ') || '\u2014'}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                    {calc.raftGov.label !== calc.fricGov.label && (
                                        <div className="text-[11px] leading-snug bg-amber-50 print:bg-transparent border border-amber-200 text-amber-900 rounded p-2 mb-3">
                                            <strong>หมายเหตุ:</strong> ข้อ 4.1 และ 4.3 แสดงรายละเอียดของ <strong>{calc.raftGov.label}</strong> ซึ่งทรุดตัวมากที่สุด (วิกฤตต่อแรงในเข็มและการทรุดตัว)
                                            ส่วนข้อ 6 ใช้ <strong>{calc.fricGov.label}</strong> ซึ่งดินรับแรงกดน้อยที่สุด จึงมีแรงเสียดทานน้อยที่สุด (วิกฤตต่อการลื่นไถล)
                                            ค่า F<Sub text="soil"/> ของทั้งสองกรณีจึงต่างกัน {Math.abs(calc.pc1.soil.Fs - calc.pc2.soil.Fs).toFixed(1)} กก. ดูตารางด้านบนประกอบ
                                        </div>
                                    )}
                                    <div className="text-[11px] text-slate-500 mb-4">
                                        แผนภาพแรงกดใต้ฐานเป็นสี่เหลี่ยมคางหมู เพราะฐานแกร่งจึงทรุดตัวเชิงเส้น พื้นที่ของแผนภาพคูณความกว้างช่วงเสาเข็มคือแรงที่ดินรับ
                                        &nbsp;|&nbsp; ตรวจ q<Sub text="max"/> = {calc.raftS.q_max.toFixed(0)} เทียบ q<Sub text="allow"/> = {base.q_allow}
                                        {' '}({(100 * calc.raftS.q_max / Math.max(1, base.q_allow)).toFixed(0)}%) {calc.okRaftQ
                                            ? <span className="text-emerald-700 font-bold">ผ่าน</span>
                                            : <span className="text-rose-700 font-bold">ไม่ผ่าน</span>}
                                    </div>

                                    {/* ── 4.2 แรงในเข็ม ── */}
                                    <h5 className="font-bold text-slate-700 text-sm mb-2">4.2 แรงในเสาเข็มแต่ละแถว</h5>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs mb-4">
                                        <thead>
                                            <tr className="border-b border-slate-300 text-slate-600">
                                                <th className="py-2">กรณี</th>
                                                <th>แถว</th>
                                                <th>x (ม.)</th>
                                                <th>w(x) (มม.)</th>
                                                <th>แทนค่า K<Sub text="pile"/> &times; w</th>
                                                <th className="text-right">P<Sub text="i"/> (กก.)</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[calc.pc1, calc.pc2].map(pc => pc.soil.rows.map((r, k) => (
                                                <tr key={pc.label + r.id} className="border-b border-slate-100">
                                                    <td className="py-1.5">{k === 0 ? pc.label : ''}</td>
                                                    <td>{r.id}</td>
                                                    <td>{r.x.toFixed(2)}</td>
                                                    <td>{(r.w * 1000).toFixed(4)}</td>
                                                    <td className="text-xs text-slate-500">{calc.Kp_raft.toLocaleString(undefined, { maximumFractionDigits: 0 })} &times; {r.w.toFixed(6)}</td>
                                                    <td className="text-right font-semibold">{r.P.toFixed(1)}</td>
                                                </tr>
                                            )))}
                                        </tbody>
                                    </table>

                                    {/* ── 4.3 สรุปการแบ่งแรง ── */}
                                    <h5 className="font-bold text-slate-700 text-sm mb-2">4.3 สรุปการแบ่งแรงแนวดิ่ง (กรณีวิกฤต {calc.raftGov.label})</h5>
                                    <div className="flex h-8 rounded overflow-hidden border border-slate-400 text-[11px] font-bold text-white mb-3">
                                        <div className="flex items-center justify-center bg-emerald-600 print:bg-emerald-600"
                                            style={{ width: Math.max(0, Math.min(100, 100 * calc.raftS.share)) + '%' }}>
                                            {calc.raftS.share > 0.10 ? 'ดิน ' + (100 * calc.raftS.share).toFixed(1) + '%' : ''}
                                        </div>
                                        <div className="flex items-center justify-center bg-indigo-600 print:bg-indigo-600"
                                            style={{ width: Math.max(0, Math.min(100, 100 * (1 - calc.raftS.share))) + '%' }}>
                                            เสาเข็ม {(100 * (1 - calc.raftS.share)).toFixed(1)}%
                                        </div>
                                    </div>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs">
                                        <thead>
                                            <tr className="border-b border-slate-300 text-slate-600">
                                                <th className="py-2">รายการ</th>
                                                <th>ที่มา</th>
                                                <th className="text-right">แรง (กก.)</th>
                                                <th className="text-right">สัดส่วน</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            <tr className="border-b border-slate-100 text-emerald-800">
                                                <td className="py-1.5 font-semibold">ดินใต้ฐานราก</td>
                                                <td className="text-xs text-slate-500">จากข้อ 4.1 ({calc.raftGov.label})</td>
                                                <td className="text-right font-semibold">{calc.raftS.Fs.toFixed(1)}</td>
                                                <td className="text-right font-semibold">{(100 * calc.raftS.share).toFixed(1)}%</td>
                                            </tr>
                                            {calc.raftS.rows.map(r => (
                                                <tr key={r.id} className="border-b border-slate-100 text-indigo-800">
                                                    <td className="py-1.5">เสาเข็มแถวที่ {r.id} (x = {r.x.toFixed(2)} ม.)</td>
                                                    <td className="text-xs text-slate-500">จากข้อ 4.2 ({calc.raftGov.label})</td>
                                                    <td className="text-right font-semibold">{r.P.toFixed(1)}</td>
                                                    <td className="text-right">{(100 * r.P / Math.max(1, calc.raftGov.V_grp)).toFixed(1)}%</td>
                                                </tr>
                                            ))}
                                            <tr className="border-b border-slate-200 text-indigo-800 bg-indigo-50 print:bg-transparent">
                                                <td className="py-1.5 font-semibold">รวมเสาเข็มทุกต้น</td>
                                                <td className="text-xs text-slate-500">{calc.N_piles} ต้น</td>
                                                <td className="text-right font-bold">{calc.raftS.rows.reduce((a, r) => a + r.P, 0).toFixed(1)}</td>
                                                <td className="text-right font-bold">{(100 * (1 - calc.raftS.share)).toFixed(1)}%</td>
                                            </tr>
                                            <tr className="font-bold bg-slate-100 print:bg-transparent">
                                                <td className="py-2">รวมทั้งหมด</td>
                                                <td className="text-xs font-normal text-slate-500">ดิน + เสาเข็ม</td>
                                                <td className="text-right">{(calc.raftS.rows.reduce((a, r) => a + r.P, 0) + calc.raftS.Fs).toFixed(1)}</td>
                                                <td className="text-right">100%</td>
                                            </tr>
                                            <tr className={Math.abs(calc.raftS.rows.reduce((a, r) => a + r.P, 0) + calc.raftS.Fs - calc.raftGov.V_grp) < 1 ? 'text-emerald-700' : 'text-rose-700'}>
                                                <td className="py-2 font-semibold">ตรวจสมดุล</td>
                                                <td className="text-xs font-normal text-slate-500">ต้องเท่ากับ V<Sub text="กลุ่ม"/> จากขั้นที่ 1 แถว {calc.raftGov.label}</td>
                                                <td className="text-right font-bold">{calc.raftGov.V_grp.toFixed(1)}</td>
                                                <td className="text-right font-bold">
                                                    {Math.abs(calc.raftS.rows.reduce((a, r) => a + r.P, 0) + calc.raftS.Fs - calc.raftGov.V_grp) < 1 ? '\u2713 ตรงกัน' : '\u2717 ไม่ตรง'}
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    <div className="mt-3 text-xs text-slate-600 bg-slate-100 print:bg-transparent p-2 rounded border border-slate-200">
                                        ทรุดตัวสูงสุด {(calc.raftS.w_max * 1000).toFixed(2)} มม. (จำกัด {raft.sLimit} มม.)
                                        {' '}{calc.okRaftSettle ? <span className="text-emerald-700 font-bold">ผ่าน</span> : <span className="text-rose-700 font-bold">ไม่ผ่าน</span>}
                                        &nbsp;|&nbsp; ดินสัมผัสฐาน {(100 * calc.raftS.contact).toFixed(0)}% ของความกว้าง
                                        &nbsp;|&nbsp; ถ้าไม่มีเสาเข็ม ดินจะต้องรับ {calc.raftGov.V_grp.toFixed(0)} กก. ทั้งหมด
                                        {' '}ซึ่งเท่ากับ {(calc.raftGov.V_grp / Math.max(0.001, calc.B * pile.spacingL)).toFixed(0)} กก./ม.&sup2;
                                        {' '}({(100 * calc.raftGov.V_grp / Math.max(1, calc.B * pile.spacingL) / Math.max(1, base.q_allow)).toFixed(0)}% ของ q<Sub text="allow"/>)
                                    </div>
                                </div>
                            ) : (
                                <table className="w-full text-left border-collapse text-sm print:text-xs">
                                    <thead>
                                        <tr className="border-b border-slate-300 text-slate-600">
                                            <th className="py-2">กรณี</th>
                                            <th>แถว</th>
                                            <th>d<Sub text="i"/> (ม.)</th>
                                            <th>V/N (กก.)</th>
                                            <th>M&middot;d/&Sigma;d&sup2; (กก.)</th>
                                            <th>P<Sub text="i"/> (กก.)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {[calc.pc1, calc.pc2].map(pc => pc.rows.map((r, k) => (
                                            <tr key={pc.label + r.id} className="border-b border-slate-100">
                                                <td className="py-1.5">{k === 0 ? pc.label : ''}</td>
                                                <td>{r.id}</td>
                                                <td>{r.d.toFixed(3)}</td>
                                                <td>{(pc.V_grp / calc.N_piles).toFixed(0)}</td>
                                                <td>{calc.sum_d2 > 0 ? (pc.M_grp * r.d / calc.sum_d2).toFixed(0) : '0'}</td>
                                                <td className="font-semibold">{r.p_axial.toFixed(0)}</td>
                                            </tr>
                                        )))}
                                    </tbody>
                                </table>
                            )}
                        </StepBox>

                        {/* ═══════════ ขั้นที่ 5 ═══════════ */}
                        <StepBox title="ขั้นที่ 5 — สรุปแรงออกแบบและตรวจสอบกำลัง">
                            <div className="text-xs bg-slate-100 print:bg-transparent border border-slate-200 rounded p-2 mb-3 leading-snug">
                                รวมผลจากทั้งสองกรณีบรรทุกเป็นค่าครอบคลุม (envelope)
                                {calc.raftMode && <span> พร้อมกรณีทนทานที่สมมติว่าดินไม่ช่วย (k<Sub text="s"/> = 0)</span>}
                            </div>
                            <table className="w-full text-left border-collapse text-sm print:text-xs mb-6">
                                <thead>
                                    <tr className="border-b border-slate-300 text-slate-600">
                                        <th className="py-2">แถว</th>
                                        <th>x (ม.)</th>
                                        <th>LC1</th>
                                        <th>LC2</th>
                                        <th>{calc.raftMode ? 'ออกแบบ' : 'แรงกดสูงสุด'}</th>
                                        <th>ตรวจแรงกด</th>
                                        {calc.raftMode && <th>ทนทาน</th>}
                                        {calc.raftMode && <th>ตรวจทนทาน</th>}
                                        <th>แรงถอน</th>
                                        <th>ตรวจแรงถอน</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {calc.pile_results.map(p => (
                                        <tr key={p.id} className="border-b border-slate-100">
                                            <td className="py-2 font-semibold">{p.id}</td>
                                            <td>{p.x.toFixed(2)}</td>
                                            <td>{p.lc1.toFixed(0)}</td>
                                            <td>{p.lc2.toFixed(0)}</td>
                                            <td className="font-bold text-rose-600">{p.p_comp.toFixed(0)}</td>
                                            <td><Badge condition={p.p_comp <= pile.allowComp} textTrue={`\u2264 ${pile.allowComp}`} textFalse={`\u003E ${pile.allowComp}`} /></td>
                                            {calc.raftMode && <td className="font-bold text-slate-700">{p.n_comp.toFixed(0)}</td>}
                                            {calc.raftMode && <td><Badge condition={p.n_comp <= pile.allowComp * calc.robustF}
                                                textTrue={`\u2264 ${(pile.allowComp * calc.robustF).toFixed(0)}`}
                                                textFalse={`\u003E ${(pile.allowComp * calc.robustF).toFixed(0)}`} /></td>}
                                            <td className="font-bold text-blue-600">{Math.abs(p.p_ten).toFixed(0)}</td>
                                            <td>{Math.abs(p.p_ten) < 1
                                                ? <span className="text-slate-400 text-xs">ไม่มีแรงถอน</span>
                                                : <Badge condition={Math.abs(p.p_ten) <= pile.allowTen} textTrue={`\u2264 ${pile.allowTen}`} textFalse={`\u003E ${pile.allowTen}`} />}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4">
                                <div className="bg-white p-4 rounded-lg border border-slate-200 text-center shadow-sm">
                                    <div className="text-xs text-slate-500 uppercase font-semibold mb-1">แรงกดสูงสุด</div>
                                    <div className="text-2xl font-bold text-rose-600 mb-2">{Math.max(0, ...calc.pile_results.map(p => p.p_comp)).toFixed(0)} <span className="text-sm text-slate-600">kg</span></div>
                                    <Badge condition={sComp.ok} textTrue={sComp.text} textFalse={sComp.text} />
                                    {calc.raftMode && <div className="text-[10px] text-slate-400 mt-2">ทนทาน {Math.max(0, ...calc.pile_results.map(p => p.n_comp)).toFixed(0)} / พิกัด {(pile.allowComp * calc.robustF).toFixed(0)} กก.</div>}
                                </div>
                                <div className="bg-white p-4 rounded-lg border border-slate-200 text-center shadow-sm">
                                    <div className="text-xs text-slate-500 uppercase font-semibold mb-1">แรงถอนสูงสุด</div>
                                    <div className="text-2xl font-bold text-blue-600 mb-2">{Math.abs(Math.min(0, ...calc.pile_results.map(p => p.p_ten))).toFixed(0)} <span className="text-sm text-slate-600">kg</span></div>
                                    <Badge condition={sTen.ok} textTrue={sTen.text} textFalse={sTen.text} />
                                    {calc.raftMode && <div className="text-[10px] text-slate-400 mt-2">ทนทาน {Math.abs(Math.min(0, ...calc.pile_results.map(p => p.n_ten))).toFixed(0)} / พิกัด {(pile.allowTen * calc.robustF).toFixed(0)} กก.</div>}
                                </div>
                                <div className="bg-white p-4 rounded-lg border border-slate-200 text-center shadow-sm">
                                    <div className="text-xs text-slate-500 uppercase font-semibold mb-1">แรงเฉือนต่อเข็ม</div>
                                    <div className="text-2xl font-bold text-amber-600 mb-2">{calc.V_shear_pile.toFixed(0)} <span className="text-sm text-slate-600">kg</span></div>
                                    <Badge condition={sShear.ok} textTrue={sShear.text} textFalse={sShear.text} />
                                    <div className="text-[10px] text-slate-400 mt-2 leading-tight">
                                        {calc.raftMode && <span>ทนทาน {calc.V_shear_pile_n.toFixed(0)} / พิกัด {(calc.shearCap * calc.robustF).toFixed(0)} กก.<br/></span>}
                                        เทียบกับ {calc.shearFromBroms ? 'ค่าที่คำนวณจาก Broms' : 'ค่าที่กรอกเอง'}
                                    </div>
                                </div>
                            </div>

                            <div className="mt-4 text-xs text-slate-500 leading-relaxed border-t border-slate-200 pt-3">
                                <strong>ขอบเขตที่ยังไม่ครอบคลุม:</strong> แรงเฉือนกระจายเท่ากันทุกเข็ม (ไม่คิดสติฟเนสด้านข้างและโมเมนต์ที่หัวเข็ม)<Ref id="J6"/>
                                &middot; ไม่คิด Group efficiency &middot; ไม่คิด Negative skin friction
                                &middot; ไม่ตรวจ Punching shear ที่ฐานราก{lat.enabled ? '' : ' \u00B7 ไม่ตรวจการโก่งตัวด้านข้างของเสาเข็ม (ปิดโมดูลข้อ 4 อยู่)'}{' '}
                                &middot; วิเคราะห์เฉพาะแกน X (2 มิติ)
                            </div>
                        </StepBox>

                        {/* ═══════════ ขั้นที่ 6 ═══════════ */}
                        <StepBox title="ขั้นที่ 6 — การแบ่งแรงในแนวราบ">
                            {calc.raftMode ? (
                                <div>
                                    <div className="text-xs bg-slate-100 print:bg-transparent border border-slate-200 rounded p-2 mb-3 leading-snug">
                                        เมื่อฐานสัมผัสดินและดินรับแรงกด F<Sub text="soil"/> อยู่จริง ย่อมมีแรงเสียดทานที่ก้นฐานมาช่วยต้านการเลื่อน
                                        แรงตั้งฉากที่ใช้คือ <strong>F<Sub text="soil"/> จากตารางในข้อ 4.1 แถว {calc.fricGov.label}</strong> ไม่ใช่ &Sigma;V ทั้งก้อน เพราะส่วนที่ถ่ายลงเสาเข็มไม่ได้กดที่ก้นฐาน
                                    </div>
                                    <div className="flex h-8 rounded overflow-hidden border border-slate-400 text-[11px] font-bold text-white mb-3">
                                        <div className="flex items-center justify-center bg-emerald-600 print:bg-emerald-600"
                                            style={{ width: Math.max(0, Math.min(100, 100 * calc.fricGov.H_fric_use / Math.max(1, calc.fricGov.P_grp))) + '%' }}>
                                            {calc.fricGov.H_fric_use / Math.max(1, calc.fricGov.P_grp) > 0.10 ? 'เสียดทาน ' + (100 * calc.fricGov.H_fric_use / Math.max(1, calc.fricGov.P_grp)).toFixed(1) + '%' : ''}
                                        </div>
                                        <div className="flex items-center justify-center bg-indigo-600 print:bg-indigo-600"
                                            style={{ width: Math.max(0, Math.min(100, 100 * calc.fricGov.H_pile_d / Math.max(1, calc.fricGov.P_grp))) + '%' }}>
                                            เสาเข็ม {(100 * calc.fricGov.H_pile_d / Math.max(1, calc.fricGov.P_grp)).toFixed(1)}%
                                        </div>
                                    </div>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs">
                                        <thead>
                                            <tr className="border-b border-slate-300 text-slate-600">
                                                <th className="py-2">รายการ</th>
                                                <th>ที่มา</th>
                                                <th className="text-right">แรง (กก.)</th>
                                                <th className="text-right">สัดส่วน</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            <tr className="border-b border-slate-200 font-semibold bg-slate-100 print:bg-transparent">
                                                <td className="py-1.5">แรงผลักด้านข้าง P<Sub text="กลุ่ม"/></td>
                                                <td className="text-xs font-normal text-slate-500">กรณีวิกฤต {calc.fricGov.label} จากขั้นที่ 1</td>
                                                <td className="text-right">{calc.fricGov.P_grp.toFixed(0)}</td>
                                                <td className="text-right">100%</td>
                                            </tr>
                                            <tr className="border-b border-slate-100">
                                                <td className="py-1.5 text-slate-600">แรงกดที่ดินรับ F<Sub text="soil"/></td>
                                                <td className="text-xs text-slate-500">จากข้อ 4.1 ตาราง F<Sub text="soil"/> แถว <strong>{calc.fricGov.label}</strong></td>
                                                <td className="text-right">{calc.fricGov.Fs_soil.toFixed(1)}</td>
                                                <td className="text-right text-slate-400">&mdash;</td>
                                            </tr>
                                            <tr className="border-b border-slate-100">
                                                <td className="py-1.5 text-slate-600">แรงเสียดทานประลัย</td>
                                                <td className="text-xs text-slate-500">f &times; F<Sub text="soil"/> = {calc.f_calc.toFixed(3)} &times; {calc.fricGov.Fs_soil.toFixed(1)}</td>
                                                <td className="text-right">{calc.fricGov.H_fric_ult.toFixed(0)}</td>
                                                <td className="text-right text-slate-400">&mdash;</td>
                                            </tr>
                                            <tr className="border-b border-slate-100 text-emerald-800">
                                                <td className="py-1.5 font-semibold">แรงเสียดทานที่นำมาใช้ได้</td>
                                                <td className="text-xs text-slate-500">หาร F.S. ลื่นไถล {fsSlideReq.toFixed(2)}<Ref id="J2"/></td>
                                                <td className="text-right font-bold">{calc.fricGov.H_fric_use.toFixed(0)}</td>
                                                <td className="text-right font-bold">{(100 * calc.fricGov.H_fric_use / Math.max(1, calc.fricGov.P_grp)).toFixed(1)}%</td>
                                            </tr>
                                            <tr className="border-b border-slate-200 text-indigo-800 bg-indigo-50 print:bg-transparent">
                                                <td className="py-1.5 font-semibold">เสาเข็มรับส่วนที่เหลือ</td>
                                                <td className="text-xs font-normal text-slate-500">{calc.fricGov.P_grp.toFixed(0)} - {calc.fricGov.H_fric_use.toFixed(0)} &divide; {calc.N_piles} ต้น</td>
                                                <td className="text-right font-bold">{calc.fricGov.H_pile_d.toFixed(0)} <span className="font-normal text-xs">= {calc.V_shear_pile.toFixed(0)}/ต้น</span></td>
                                                <td className="text-right font-bold">{(100 * calc.fricGov.H_pile_d / Math.max(1, calc.fricGov.P_grp)).toFixed(1)}%</td>
                                            </tr>
                                            <tr className="text-slate-600">
                                                <td className="py-1.5">กรณีทนทาน ไม่มีแรงเสียดทาน</td>
                                                <td className="text-xs text-slate-500">เข็มรับทั้งหมด &divide; {calc.N_piles} ต้น</td>
                                                <td className="text-right">{calc.fricGov.H_pile_n.toFixed(0)} <span className="text-xs">= {calc.V_shear_pile_n.toFixed(0)}/ต้น</span></td>
                                                <td className="text-right">100%</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    <div className="mt-2 text-[11px] text-slate-500 leading-snug">
                                        แนวราบต่างจากแนวดิ่ง: แรงเสียดทานทำงานเต็มที่ตั้งแต่เคลื่อน 2-5 มม. แล้วคงที่แบบพลาสติก
                                        ส่วนเสาเข็มต้องเคลื่อน 6-12 มม. จึงถึงพิกัด ที่ระยะเคลื่อนตัวออกแบบ แรงเสียดทานจึงทำงานเต็มที่แล้ว การนำมาบวกกันจึงมีเหตุผลรองรับ
                                        &nbsp;|&nbsp; ยังไม่คิดแรงดันดินด้านรับ (Passive) หน้า Toe ซึ่งเป็นการคิดแบบปลอดภัย
                                    </div>
                                </div>
                            ) : (
                                <div className="text-sm text-slate-700 leading-snug">
                                    โหมด <strong>Full Load</strong> สมมติว่าดินใต้ฐานไม่รับแรงกดเลย เมื่อไม่มีแรงตั้งฉากที่ก้นฐาน จึงไม่มีแรงเสียดทานมาช่วย
                                    ซึ่งสอดคล้องกับสมมติฐานในแนวดิ่ง แรงผลักทั้งหมด <strong>{calc.P_grp_gov.toFixed(0)} กก./ช่วง</strong> จึงถูกส่งไปเป็นแรงเฉือนในเสาเข็ม
                                    = {calc.V_shear_pile.toFixed(0)} กก./ต้น
                                    <div className="mt-2 text-xs text-slate-500">
                                        หากต้องการให้แรงเสียดทานก้นฐานมาช่วย ต้องเปลี่ยนไปใช้โหมด Piled Raft และยืนยันว่าฐานสัมผัสดินจริง
                                    </div>
                                </div>
                            )}
                            <div className={`mt-3 p-3 rounded text-sm border print:bg-transparent ${(calc.util_slide_sys <= 1 && (!calc.raftMode || calc.util_slide_n <= 1)) ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-300'}`}>
                                <strong>กำลังต้านการลื่นไถลของทั้งระบบ</strong> เทียบแรงผลัก {calc.P_grp_gov.toFixed(0)} กก.
                                <table className="w-full text-left border-collapse text-xs mt-2">
                                    <tbody>
                                        <tr className="border-b border-slate-300">
                                            <td className="py-1">กรณีออกแบบ: เสียดทาน {calc.H_fric_sys.toFixed(0)} + เข็ม {(calc.N_piles * (calc.shearCapValid ? calc.shearCap : 0)).toFixed(0)} ({calc.N_piles} ต้น)</td>
                                            <td className="text-right font-bold">{calc.R_slide_sys.toFixed(0)} กก.</td>
                                            <td className={`text-right font-bold ${calc.util_slide_sys <= 1 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                {Number.isFinite(calc.util_slide_sys) ? (100 * calc.util_slide_sys).toFixed(0) + '%' : '-'} {calc.util_slide_sys <= 1 ? '(ผ่าน)' : '(เกิน)'}
                                            </td>
                                        </tr>
                                        {calc.raftMode && (
                                            <tr>
                                                <td className="py-1">กรณีทนทาน: ไม่มีเสียดทาน เข็มรับทั้งหมด (พิกัด &times; {calc.robustF.toFixed(2)})</td>
                                                <td className="text-right font-bold">{calc.R_slide_sys_n.toFixed(0)} กก.</td>
                                                <td className={`text-right font-bold ${calc.util_slide_n <= 1 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                    {Number.isFinite(calc.util_slide_n) ? (100 * calc.util_slide_n).toFixed(0) + '%' : '-'} {calc.util_slide_n <= 1 ? '(ผ่าน)' : '(เกิน)'}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                                {calc.raftMode && calc.util_slide_sys <= 1 && calc.util_slide_n > 1 && (
                                    <div className="mt-2 text-xs text-rose-800 leading-snug">
                                        กรณีออกแบบผ่านเพราะมีแรงเสียดทานช่วย แต่กรณีทนทานไม่ผ่าน &mdash; ถ้าฐานหลุดจากดินเมื่อใด เสาเข็มจะรับแรงราบไม่ไหว
                                        ทางแก้: เพิ่มจำนวนเข็ม ใช้เข็มเอียง หรือเพิ่มกำลังด้านข้างของเข็ม
                                    </div>
                                )}
                            </div>
                        </StepBox>

                        {/* ═══════════ ขั้นที่ 7 ═══════════ */}
                        {calc.raftMode && calc.raftS && calc.raftN && (
                            <StepBox title="ขั้นที่ 7 — กรณีตรวจความทนทาน (ถ้าดินหลุดจากใต้ฐาน)">
                                <div className={`p-3 rounded-lg border-2 print:break-inside-avoid ${calc.okPileComp && calc.okPileShear ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'}`}>
                                    <div className="text-[13px] leading-snug text-slate-700">
                                        รันซ้ำด้วย k<Sub text="s"/> = 0 ซึ่งให้ผลเท่ากับโหมด Full Load พอดี<Ref id="J1"/>
                                    </div>
                                    <table className="w-full text-left border-collapse text-sm print:text-xs mt-2">
                                        <tbody>
                                            <tr className="border-b border-slate-300">
                                                <td className="py-1.5">แรงกดสูงสุดในเข็ม</td>
                                                <td className="text-right">{Math.max.apply(null, calc.pile_results.map(p => p.p_comp)).toFixed(0)} &rarr; <strong>{Math.max.apply(null, calc.pile_results.map(p => p.n_comp)).toFixed(0)}</strong> กก.</td>
                                                <td className="text-right">พิกัด {(pile.allowComp * calc.robustF).toFixed(0)}</td>
                                            </tr>
                                            <tr>
                                                <td className="py-1.5">แรงเฉือนต่อเข็ม</td>
                                                <td className="text-right">{calc.V_shear_pile.toFixed(0)} &rarr; <strong>{calc.V_shear_pile_n.toFixed(0)}</strong> กก.</td>
                                                <td className="text-right">พิกัด {(calc.shearCap * calc.robustF).toFixed(0)}</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    <div className="mt-2 text-xs text-slate-600 leading-relaxed border-t border-slate-300 pt-2">
                                        <strong>หลักการ:</strong> ให้ดินเป็นตัวช่วยเรื่องการใช้งาน (ลดการทรุดตัวและแรงในเข็ม)
                                        แต่ความปลอดภัยขั้นสุดท้ายต้องไม่ฝากไว้กับมัน ทั้งสองกรณีจึงต้องผ่านพร้อมกัน
                                        {calc.robustF > 1 && <span className="text-amber-700"> &mdash; การตั้งตัวคูณ {calc.robustF.toFixed(2)} คือการยอมกินเข้าไปในส่วนความปลอดภัยของเข็ม ต้องมีเหตุผลรองรับตามมาตรฐานที่ใช้</span>}
                                    </div>
                                </div>
                                <div className="mt-3 text-xs text-slate-500 leading-relaxed">
                                    <strong>เงื่อนไขที่ต้องเป็นจริง:</strong> ฐานหล่อบนดินเดิมที่เตรียมพื้นดี &middot; ดินใต้ฐานไม่อัดตัวคายน้ำหรือทรุดตามหลัง
                                    &middot; ไม่มีการขุดเปิดหรือกัดเซาะฝั่ง Toe ภายหลัง &middot; ยอมรับการทรุดตัวที่คำนวณได้
                                    &middot; K<Sub text="pile"/> ควรมาจากผลทดสอบ static load test ไม่ใช่การประมาณ
                                    &middot; ออกแบบตัวฐานรากด้วยค่าครอบคลุมทั้งสองกรณี (แรงกระจายใต้ฐาน กับ แรงกระจุกที่หัวเข็ม)
                                </div>
                            </StepBox>
                        )}

                        {lat.enabled && (
                            <StepBox title={`ขั้นที่ ${calc.raftMode ? 8 : 7} — กำลังรับแรงด้านข้างของเสาเข็ม (Broms)`}>
                                <div className="text-xs bg-cyan-50 print:bg-transparent border border-cyan-200 text-cyan-900 rounded p-2 mb-4 leading-snug">
                                    แรงด้านข้างเกือบทั้งหมดถ่ายลงดินในช่วง <strong>{lateral.charLen.toFixed(1)} ม. บนสุด</strong> ({lat.soilType === 'clay' ? '1/β' : 'T'} = ระยะยาวลักษณะ)
                                    ความยาวเข็มที่เกินจากนี้แทบไม่ช่วยเพิ่มกำลังด้านข้าง จึงต้องใช้ค่าดินของชั้นบนสุด ไม่ใช่ค่าเฉลี่ยตลอดความลึก
                                </div>

                                <CalcBlock title="ประกาศตัวแปรและคุณสมบัติหน้าตัด">
                                    <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-x-6 text-xs text-slate-600">
                                        <div className="py-0.5">D = {lat.D.toFixed(3)} ม. {lat.shape === 'circle' ? `(กลม รูใน ${lat.di.toFixed(3)} ม.)` : '(สี่เหลี่ยมตัน)'}</div>
                                        <div className="py-0.5">I = {lateral.I.toExponential(4)} ม.⁴ &nbsp;|&nbsp; Z = {lateral.Zs.toExponential(4)} ม.&sup3;</div>
                                        <div className="py-0.5">f&apos;<Sub text="c"/> = {lat.fcPile} ksc &rarr; E<Sub text="c"/> = 4700&radic;f&apos;c = {lateral.Ec_MPa.toFixed(0)} MPa<Ref id="R29"/></div>
                                        <div className="py-0.5">EI = {lat.eiFactor} &times; E<Sub text="c"/> &times; I = {lateral.EI.toFixed(0)} kN&middot;ม.&sup2; (ใช้หาระยะโก่ง)</div>
                                        <div className="py-0.5">EI<Sub text="ตรวจแตกร้าว"/> = {lateral.crackGross ? <span>E<Sub text="c"/> &times; I = {lateral.EI_g.toFixed(0)} kN&middot;ม.&sup2; (หน้าตัดเต็ม)</span> : <span>{lateral.EI.toFixed(0)} kN&middot;ม.&sup2; (แตกร้าว ตามรุ่นก่อน)</span>}</div>
                                        <div className="py-0.5">M<Sub text="cr"/> = (f<Sub text="r"/> + f<Sub text="pe"/>) &times; Z = {lateral.Mcr.toFixed(1)} kN&middot;ม.<Ref id="R31"/></div>
                                        <div className="py-0.5">M<Sub text="u"/> = {lat.muFactor} &times; M<Sub text="cr"/> = {lateral.My.toFixed(1)} kN&middot;ม.</div>
                                        {lat.soilType === 'clay'
                                            ? <div className="py-0.5">c<Sub text="u"/> = {lat.cu} ต./ม.&sup2; = {lateral.cu_kPa.toFixed(1)} kPa &rarr; k = 67c<Sub text="u"/> = {lateral.k.toFixed(0)} kN/ม.&sup2;<Ref id="R23"/></div>
                                            : <div className="py-0.5">n<Sub text="h"/> = {lateral.quad ? lateral.quad.nh : '-'} kN/ม.&sup3; (ทราย{lat.sandDensity === 'loose' ? 'หลวม' : lat.sandDensity === 'dense' ? 'แน่น' : 'ปานกลาง'})<Ref id="R25"/></div>}
                                        <div className="py-0.5">{lat.soilType === 'clay'
                                            ? <span>&beta; = (k / 4EI)^0.25 = {lateral.beta.toFixed(4)} 1/ม. &rarr; 1/&beta; = {lateral.charLen.toFixed(2)} ม.<Ref id="R20"/></span>
                                            : <span>T = (EI / n<Sub text="h"/>)^0.2 = {lateral.T.toFixed(3)} ม.<Ref id="R24"/></span>}</div>
                                        <div className="py-0.5">การยึดหัวเข็ม: <strong>{lateral.isFixed ? 'ยึดแน่น' : 'หมุนได้'}</strong> &rarr; จำนวนจุดคราก n = {lateral.nHinge}</div>
                                    </div>
                                </CalcBlock>

                                <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 mb-4 text-xs">
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-slate-500 leading-relaxed">EI (แตกร้าว)<Ref id="R29"/></div>
                                        <div className="font-bold text-slate-700">{lateral.EI.toFixed(0)} kN·m²</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-slate-500 leading-relaxed">M<Sub text="cr"/> / M<Sub text="u"/><Ref id="R31"/></div>
                                        <div className="font-bold text-slate-700">{lateral.Mcr_tm.toFixed(2)} / {lateral.My_tm.toFixed(2)} ต.·ม.</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-slate-500 leading-relaxed">{lat.soilType === 'clay' ? 'k = 67c_u' : 'n_h'}<Ref id="R23"/></div>
                                        <div className="font-bold text-slate-700">{lat.soilType === 'clay' ? lateral.k.toFixed(0) + ' kN/m²' : 'T = ' + lateral.T.toFixed(2) + ' ม.'}</div>
                                    </div>
                                    <div className="bg-white print:bg-transparent p-2 rounded border border-slate-200 text-center">
                                        <div className="text-slate-500 leading-relaxed">ระยะยาวลักษณะ<Ref id="R20"/></div>
                                        <div className="font-bold text-slate-700">{lateral.charLen.toFixed(2)} ม.</div>
                                    </div>
                                </div>

                                <table className="w-full text-left border-collapse text-sm print:text-xs mb-4">
                                    <thead>
                                        <tr className="border-b border-slate-300 text-slate-600">
                                            <th className="py-2">กลไกที่ตรวจ</th>
                                            <th>สมการ<Ref id="R21"/></th>
                                            <th>แทนค่า (หน่วย kN, m)</th>
                                            <th className="text-right">H (กก.)</th>
                                            <th className="text-right">H (ตัน)</th>
                                            <th>สถานะ</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {lateral.modes.map(m => (
                                            <tr key={m.key} className={`border-b border-slate-100 ${m === lateral.gov ? 'bg-amber-50 font-bold' : ''}`}>
                                                <td className="py-2">{m.label}</td>
                                                <td className="text-[11px] text-slate-500 font-mono">
                                                    {m.key === 'defl' && (lat.soilType === 'clay'
                                                        ? (lateral.isFixed ? 'y = Hβ/k' : 'y = 2Hβ/k')
                                                        : (lateral.isFixed ? 'y = 0.93HT³/EI' : 'y = 2.43HT³/EI'))}
                                                    {m.key === 'crack' && (lat.soilType === 'clay'
                                                        ? (lateral.isFixed ? 'M = H/2β' : 'M = 0.322H/β')
                                                        : (lateral.isFixed ? 'M = 0.93HT' : 'M = 0.77HT'))}
                                                    {m.key === 'broms' && (lat.soilType === 'clay'
                                                        ? `${lateral.nHinge}M_y = H(1.5D + 0.5f)`
                                                        : `${lateral.nHinge}M_y = 0.67Hf`)}
                                                </td>
                                                <td className="text-[11px] text-slate-500 font-mono">
                                                    {m.key === 'defl' && `${(lat.yLimit / 1000).toFixed(4)} ÷ ${lateral.y_per_H.toExponential(3)} = ${m.H.toFixed(1)} kN`}
                                                    {m.key === 'crack' && `${lateral.Mcr.toFixed(1)} ÷ ${lateral.M_per_H_crack.toExponential(3)} = ${m.H.toFixed(1)} kN` + (lateral.crackGross ? ` (EI เต็ม ${lateral.EI_g.toFixed(0)}, ${lat.soilType === 'clay' ? 'β = ' + lateral.beta_crack.toFixed(4) : 'T = ' + lateral.T_crack.toFixed(3)})` : ' (EI แตกร้าว)')}
                                                    {m.key === 'broms' && lateral.quad && (lat.soilType === 'clay'
                                                        ? `a=${lateral.quad.a.toExponential(3)} b=${lateral.quad.b.toFixed(3)} c=${lateral.quad.c.toFixed(1)} → H_ult=${lateral.H_ult.toFixed(1)} ÷ ${lat.fsBroms}`
                                                        : `Kp=${lateral.quad.Kp.toFixed(2)} γ'=${lateral.quad.g_eff.toFixed(2)} → H_ult=${lateral.H_ult.toFixed(1)} ÷ ${lat.fsBroms}`)}
                                                </td>
                                                <td className="text-right">{lateral.toKg(m.H).toFixed(0)}</td>
                                                <td className="text-right">{(lateral.toKg(m.H) / 1000).toFixed(2)}</td>
                                                <td>{m === lateral.gov ? <span className="text-amber-700">← คุมค่า</span> : ''}</td>
                                            </tr>
                                        ))}
                                        <tr className="font-bold bg-slate-100">
                                            <td className="py-2" colSpan="2">
                                                ใช้ได้ต่อต้น {lateral.pMult < 1 && <span className="font-normal text-xs">(คูณ p-multiplier {lateral.pMult})</span>}
                                            </td>
                                            <td className="text-[11px] font-normal text-slate-500 font-mono">
                                                {lateral.toKg(lateral.gov.H).toFixed(0)} × {lateral.pMult.toFixed(2)}
                                            </td>
                                            <td className="text-right text-cyan-700">{lateral.H_allow_kg.toFixed(0)}</td>
                                            <td className="text-right text-cyan-700">{(lateral.H_allow_kg / 1000).toFixed(2)}</td>
                                            <td></td>
                                        </tr>
                                    </tbody>
                                </table>

                                <div className={`p-3 rounded-lg border-2 ${calc.okPileShear ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'} print:bg-transparent`}>
                                    <div className="text-sm">
                                        <strong>เทียบกับแรงที่ต้องรับ:</strong> V<Sub text="shear"/> = {calc.V_shear_pile.toFixed(0)} กก./ต้น
                                        {' '}เทียบกับกำลังที่ใช้ได้ {calc.shearCapValid ? calc.shearCap.toFixed(0) + ' กก.' : '(ยังไม่ได้กำหนด)'}
                                        {' '}{calc.okPileShear
                                            ? <span className="text-emerald-700 font-bold">ผ่านเกณฑ์</span>
                                            : <span className="text-rose-700 font-bold">ไม่ผ่านเกณฑ์ &mdash; {sShear.text}</span>}
                                        {!calc.shearFromBroms && <span className="text-slate-500 text-xs"> (ใช้ค่าที่กรอกเอง ไม่ใช่ค่าจาก Broms)</span>}
                                    </div>
                                    {!calc.okPileShear && (
                                        <div className="mt-2 text-xs text-rose-800 leading-snug">
                                            ทางแก้ตามลำดับความคุ้มค่า: (1) ใช้ <strong>เข็มเอียง (raker)</strong> แปลงแรงราบเป็นแรงตามแกน
                                            เอียง 1:4 ให้องค์ประกอบแนวราบราว {(0.242 * pile.allowComp).toFixed(0)} กก./ต้น หรือราว {(0.242 * pile.allowComp / Math.max(calc.V_shear_pile, 1)).toFixed(0)} เท่าของแรงด้านข้างที่ต้องรับ
                                            &nbsp;(2) เพิ่มจำนวนเข็ม &nbsp;(3) ขยายหน้าตัดเข็ม &nbsp;(4) ปรับปรุงดินชั้นบนหน้า Toe
                                        </div>
                                    )}
                                </div>

                                <div className="mt-3 text-xs text-slate-500 leading-relaxed">
                                    <strong>ข้อจำกัดของโมดูลนี้:</strong> สมมติดินชั้นเดียวสม่ำเสมอ ไม่ใช่ profile จริงจาก boring log
                                    &middot; ใช้สมการเข็มยาว (long pile) &middot; ไม่คิดผลของแรงตามแกนต่อกำลังโมเมนต์ของหน้าตัด
                                    (เข็มที่รับแรงถอนจะรับโมเมนต์ได้น้อยลงมาก) &middot; p-multiplier ต้องกรอกเอง
                                    &middot; สำหรับงานที่ต้องเซ็นรับรอง ควรยืนยันด้วยการวิเคราะห์ p-y (LPILE / ALLPILE) หรือผลทดสอบแรงด้านข้างจริง
                                </div>
                            </StepBox>
                        )}
                    </div>
                );
            };

            /* ตาราง REFS ใช้ทั้งในแท็บคู่มือ และในรายงานพิมพ์/Word (แท็บคู่มือไม่ถูกพิมพ์) */
            const RefsTable = () => (
                    <table className="w-full text-left border-collapse text-sm print:text-xs mb-6">
                        <thead>
                            <tr className="border-b-2 border-slate-300 text-slate-600">
                                <th className="py-2 w-12">รหัส</th>
                                <th className="w-1/4">สมการ</th>
                                <th className="w-1/4">ที่มา</th>
                                <th>หมายเหตุและข้อจำกัด</th>
                            </tr>
                        </thead>
                        <tbody>
                            {Object.keys(REFS).map(k => (
                                <tr key={k} className={`border-b border-slate-100 ${k.charAt(0) === 'J' ? 'bg-amber-50 print:bg-transparent' : ''}`}>
                                    <td className="py-2 font-bold align-top">
                                        <span className={`px-1.5 py-0.5 rounded text-xs ${k.charAt(0) === 'J' ? 'bg-amber-200 text-amber-900' : 'bg-slate-200 text-slate-700'}`}>{k}</span>
                                    </td>
                                    <td className="align-top font-mono text-xs">{REFS[k][0]}</td>
                                    <td className="align-top text-xs">{REFS[k][1]}</td>
                                    <td className="align-top text-xs text-slate-600">{REFS[k][2]}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
            );

            const TabManual = () => (
                <div className="space-y-6">
                    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm text-sm text-slate-700 leading-relaxed animate-[fadeIn_0.3s_ease-in-out]">
                            <h3 className="font-bold text-lg text-slate-800 border-b pb-2">ความหมายของตัวแปรที่ใช้ในการคำนวณ</h3>
                            <p className="text-xs text-slate-500 mt-2">
                                หน่วยที่ใช้ตลอดทั้งโปรแกรม: ความยาวเป็นเมตร แรงเป็นกิโลกรัม โมเมนต์เป็น กก.-ม. หน่วยแรงเป็น กก./ม.&sup2;
                                ยกเว้นที่ระบุไว้เป็นอย่างอื่น (เช่น c<Sub text="u"/> เป็น ตัน/ม.&sup2; และ f&apos;<Sub text="c"/> เป็น ksc)
                            </p>

                            <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-x-8">

                                <GlossBlock title="1. มิติของกำแพงและฐานราก" items={[
                                    ['H', 'ความสูงของตัวกำแพงเหนือฐานราก (Stem)'],
                                    [<span>T<Sub text="1"/></span>, 'ความหนาของฐานราก'],
                                    ['C', 'ระยะยื่นของฐานรากด้านหน้า (Toe)'],
                                    ['D', 'ความกว้างของโคนกำแพง'],
                                    ['G', 'ความกว้างของยอดกำแพง'],
                                    ['F', 'ระยะยื่นของฐานรากด้านหลัง (Heel)'],
                                    ['B', 'ความกว้างฐานรากรวม = C + D + F'],
                                    ['m', 'ระยะลาดของหลังกำแพง = D - G'],
                                    [<span>H<Sub text="tot"/></span>, 'ความสูงรวมถึงก้นฐานราก = H + T\u2081 ใช้เป็นความสูงของแผนภาพแรงดันด้านข้าง'],
                                    ['L', 'ความยาวกำแพงที่นำมาคิด ปกติใช้ 1.00 ม. คือคิดแบบต่อความยาว 1 เมตร']
                                ]} />

                                <GlossBlock title="2. ระดับน้ำใต้ดิน"
                                    note="ตัวแปรสองชุดนี้ต่างกัน h ใช้กับแรงดันด้านข้างซึ่งลึกถึงก้นฐาน ส่วน d ใช้กับน้ำหนักดินซึ่งมีเฉพาะช่วงความสูงตัวกำแพง"
                                    items={[
                                    ['Water Depth', 'ความลึกจากผิวดินถึงระดับน้ำ ตั้งค่าให้เกิน H + T\u2081 เพื่อจำลองกรณีไม่มีน้ำใต้ดิน'],
                                    [<span>d<Sub text="w"/></span>, 'ความลึกถึงระดับน้ำ หลังจำกัดให้อยู่ในช่วง 0 ถึง H + T\u2081'],
                                    [<span>h<Sub text="dry"/></span>, 'ความหนาชั้นดินแห้งทั้งหมด จากผิวดินถึงระดับน้ำ ใช้คิดแรงดันด้านข้าง'],
                                    [<span>h<Sub text="w"/></span>, 'ความสูงน้ำจากระดับน้ำลงถึงก้นฐานราก ใช้ทั้งแรงดันด้านข้างและแรงยกใต้ฐาน'],
                                    [<span>d<Sub text="2"/></span>, 'ส่วนแห้งเฉพาะในช่วงความสูง H ใช้คิดน้ำหนักดินเท่านั้น'],
                                    [<span>d<Sub text="3"/></span>, 'ส่วนจมน้ำเฉพาะในช่วงความสูง H ใช้คิดน้ำหนักดินเท่านั้น']
                                ]} />

                                <GlossBlock title="3. คุณสมบัติดินและวัสดุ" items={[
                                    [<span>&gamma;<Sub text="c"/></span>, 'หน่วยน้ำหนักดินอัดแน่นเหนือระดับน้ำ'],
                                    [<span>&gamma;<Sub text="sat"/></span>, 'หน่วยน้ำหนักดินอิ่มตัวด้วยน้ำ (total unit weight) ใต้ระดับน้ำ'],
                                    [<span>&gamma;<Sub text="w"/></span>, 'หน่วยน้ำหนักของน้ำ 1,000 กก./ม.\u00B3'],
                                    [<span>&gamma;<Sub text="sub"/></span>, 'หน่วยน้ำหนักจมตัว = \u03B3_sat - \u03B3_w ใช้กับแรงดันดินแบบหน่วยแรงประสิทธิผล'],
                                    [<span>&gamma;<Sub text="concrete"/></span>, 'หน่วยน้ำหนักคอนกรีต กรอกได้เอง (เดิมตายตัวที่ 2,400)'],
                                    [<span>&phi;<Sub text="backfill"/></span>, 'มุมเสียดทานภายในของดินถมหลังกำแพง ใช้หา K'],
                                    [<span>&phi;<Sub text="base"/></span>, 'มุมเสียดทานระหว่างก้นฐานกับดินเดิม ใช้หา f'],
                                    ['f', 'สัมประสิทธิ์แรงเสียดทานที่ก้นฐาน = tan \u03B4 โดย \u03B4 = (\u03B4/\u03C6) \u00D7 \u03C6_base ค่าเริ่มต้น \u2154'],
                                    [<span>q<Sub text="allow"/></span>, 'กำลังรับน้ำหนักปลอดภัยของดินเดิม'],
                                    ['Surcharge (q)', 'น้ำหนักบรรทุกจรกดทับผิวดินหลังกำแพง'],
                                    [<span>c<Sub text="u"/></span>, 'กำลังรับแรงเฉือนแบบไม่ระบายน้ำของดินเหนียว หน่วย ตัน/ม.\u00B2 ใช้เฉพาะโมดูลแรงด้านข้าง']
                                ]} />

                                <GlossBlock title="4. สัมประสิทธิ์แรงดันดิน"
                                    note="เลือกเองได้ หรือให้อัตโนมัติ ซึ่งจะใช้ K0 เมื่อเปิดใช้เสาเข็ม"
                                    items={[
                                    [<span>K<Sub text="a"/></span>, 'สภาวะ Active = tan\u00B2(45 - \u03C6/2) ใช้ได้ต่อเมื่อกำแพงขยับออกจากดินได้ราว 0.001-0.004H'],
                                    [<span>K<Sub text="0"/></span>, 'สภาวะ At-rest = 1 - sin \u03C6 ใช้เมื่อกำแพงถูกยึดไม่ให้ขยับ เช่น ยืนบนเสาเข็ม'],
                                    ['K', 'ค่าที่โปรแกรมใช้จริงในการคำนวณ แสดงไว้ในหน้าพารามิเตอร์และหัวรายงาน'],
                                    [<span>K<Sub text="p"/></span>, 'สัมประสิทธิ์แรงดันดินด้านรับ = tan\u00B2(45 + \u03C6/2) ใช้เฉพาะสมการ Broms ในดินทราย']
                                ]} />

                                <GlossBlock title="5. แรงผลักด้านข้าง" wide
                                    note="p คือความเข้มของแรงดัน (กก./ม.²) ส่วน P คือแรงลัพธ์ (กก.) และ y คือแขนโมเมนต์วัดจากก้นฐานราก"
                                    items={[
                                    [<span>p<Sub text="1"/></span>, 'แรงดันจาก Surcharge = K \u00D7 q สม่ำเสมอตลอดความสูง'],
                                    [<span>p<Sub text="2"/></span>, 'แรงดันจากดินแห้ง = K \u00D7 \u03B3_c \u00D7 h_dry คิดที่ระดับน้ำ'],
                                    [<span>p<Sub text="3"/></span>, 'แรงดันจากดินจมน้ำ = K \u00D7 \u03B3_sub \u00D7 h_w คิดที่ก้นฐานราก'],
                                    [<span>p<Sub text="4"/></span>, 'แรงดันน้ำ = \u03B3_w \u00D7 h_w คิดที่ก้นฐานราก'],
                                    [<span>P<Sub text="1"/></span>, 'แรงจาก Surcharge รูปสี่เหลี่ยม = p\u2081 \u00D7 H_tot \u00D7 L'],
                                    [<span>P<Sub text="2,tri"/></span>, 'แรงจากดินแห้ง รูปสามเหลี่ยม ช่วงเหนือระดับน้ำ'],
                                    [<span>P<Sub text="2,rect"/></span>, 'แรงจากดินแห้ง รูปสี่เหลี่ยม ช่วงใต้ระดับน้ำ (หน่วยแรงคงที่ต่อลงไป)'],
                                    [<span>P<Sub text="3"/></span>, 'แรงจากดินจมน้ำ รูปสามเหลี่ยม ช่วงใต้ระดับน้ำ'],
                                    [<span>P<Sub text="4"/></span>, 'แรงดันน้ำ รูปสามเหลี่ยม ช่วงใต้ระดับน้ำ'],
                                    [<span>y<Sub text="1"/> ถึง y<Sub text="4"/></span>, 'แขนโมเมนต์ของแต่ละแรง วัดจากก้นฐานรากขึ้นไป'],
                                    [<span>&Sigma;P</span>, 'ผลรวมแรงผลักด้านข้างทั้งหมด'],
                                    [<span>&Sigma;M<Sub text="O"/></span>, 'โมเมนต์พลิกคว่ำรอบจุด Toe = ผลรวมของ P \u00D7 y']
                                ]} />

                                <GlossBlock title="6. น้ำหนักและโมเมนต์ต้านทาน" wide
                                    note="x คือระยะจาก Toe (x = 0) ถึงจุดศูนย์ถ่วงของน้ำหนักแต่ละก้อน"
                                    items={[
                                    [<span>W<Sub text="1"/></span>, 'ฐานรากส่วนที่ยื่นออกด้านหน้า (ช่วง Toe)'],
                                    [<span>W<Sub text="2"/></span>, 'ตัวกำแพงส่วนที่เป็นสี่เหลี่ยม กว้าง G'],
                                    [<span>W<Sub text="3"/></span>, 'ตัวกำแพงส่วนที่เป็นสามเหลี่ยม จากการลาดหลังกำแพง กว้าง m'],
                                    [<span>W<Sub text="4"/></span>, 'ฐานรากส่วนที่เหลือ ช่วงใต้ตัวกำแพงและ Heel'],
                                    [<span>W<Sub text="5"/></span>, 'ลิ่มดินเหนือหลังกำแพงที่ลาดเอียง แยกคิดส่วนแห้งกับส่วนจมน้ำ'],
                                    [<span>W<Sub text="6"/></span>, 'ดินแห้งที่กดทับบน Heel'],
                                    [<span>W<Sub text="7"/></span>, 'ดินจมน้ำที่กดทับบน Heel ใช้ \u03B3_sat จึงต้องหักแรงยกใต้ฐานออก'],
                                    [<span>W<Sub text="8"/></span>, 'Surcharge ที่กดทับบน Heel เป็นน้ำหนักจร'],
                                    [<span>x<Sub text="1"/> ถึง x<Sub text="8"/></span>, 'ระยะจาก Toe ถึงจุดศูนย์ถ่วงของแต่ละน้ำหนัก'],
                                    [<span>&Sigma;V</span>, 'ผลรวมน้ำหนักแนวดิ่ง W\u2081 ถึง W\u2088'],
                                    [<span>&Sigma;M<Sub text="R"/></span>, 'โมเมนต์ต้านทานรอบ Toe = ผลรวมของ W \u00D7 x'],
                                    [<span>&Sigma;V<Sub text="perm"/></span>, 'น้ำหนักถาวรอย่างเดียว ไม่รวม W\u2088 ใช้ในกรณีบรรทุก LC2']
                                ]} />

                                <GlossBlock title="7. แรงดันน้ำยกใต้ฐานราก (Uplift)"
                                    note="ต้องคิดเสมอเมื่อมีน้ำเหนือก้นฐาน เพราะน้ำหนักดินใต้น้ำใช้ γ_sat ซึ่งรวมน้ำหนักน้ำไว้แล้ว"
                                    items={[
                                    [<span>u<Sub text="heel"/></span>, 'แรงดันน้ำยกที่ขอบ Heel = \u03B3_w \u00D7 h_w'],
                                    [<span>u<Sub text="toe"/></span>, 'แรงดันน้ำยกที่ขอบ Toe เท่ากับ u_heel ถ้าไม่มีระบบระบายน้ำ หรือเป็น 0 ถ้าระบายที่ Toe'],
                                    ['U', 'แรงยกรวมใต้ฐาน = พื้นที่ของแผนภาพแรงดัน \u00D7 B \u00D7 L'],
                                    [<span>x<Sub text="U"/></span>, 'ระยะจาก Toe ถึงจุดศูนย์ถ่วงของแรงยก'],
                                    [<span>M<Sub text="U"/></span>, 'โมเมนต์ของแรงยกรอบ Toe = U \u00D7 x_U ถูกหักออกจาก \u03A3M_R'],
                                    ['โหมดเต็มค่า / สามเหลี่ยม', 'เต็มค่าคือสมมติไม่มีระบบระบายน้ำ (ปลอดภัยกว่า) สามเหลี่ยมคือมีชั้นระบายน้ำที่ Toe']
                                ]} />

                                <GlossBlock title="8. กรณีบรรทุก (Load Cases)"
                                    note="โปรแกรมคำนวณทั้งสองกรณีแล้วใช้ค่าที่วิกฤตที่สุดของแต่ละหัวข้อในการตัดสิน"
                                    items={[
                                    ['LC1', 'คิด Surcharge จรทั้งด้านผลักและด้านต้าน'],
                                    ['LC2', 'คิด Surcharge จรเฉพาะด้านผลัก ตัด W\u2088 ออกจากแรงต้าน เพราะน้ำหนักจรหายไปเมื่อไหร่ก็ได้'],
                                    [<span>&Sigma;V สุทธิ</span>, '\u03A3V ของกรณีนั้น หักแรงยกใต้ฐาน U แล้ว'],
                                    [<span>&Sigma;M<Sub text="R"/> สุทธิ</span>, '\u03A3M_R ของกรณีนั้น หักโมเมนต์ของแรงยก M_U แล้ว'],
                                    ['กรณีวิกฤต', 'กรณีที่ให้ผลแย่ที่สุดของหัวข้อนั้น ๆ ซึ่งอาจไม่ใช่กรณีเดียวกันทุกหัวข้อ']
                                ]} />

                                <GlossBlock title="9. เสถียรภาพและแรงอัดใต้ฐาน" wide items={[
                                    [<span>F.S.<Sub text="OT"/></span>, 'อัตราส่วนความปลอดภัยต่อการพลิกคว่ำ = \u03A3M_R สุทธิ \u00F7 \u03A3M_O'],
                                    [<span>F.S.<Sub text="Slide"/></span>, 'อัตราส่วนความปลอดภัยต่อการลื่นไถล = f \u00D7 (\u03A3V - U) \u00F7 \u03A3P'],
                                    ['เกณฑ์ F.S. ขั้นต่ำ', 'ค่าที่ผู้ใช้กำหนดเอง ตำราส่วนใหญ่ใช้ 2.0-3.0 สำหรับพลิกคว่ำ และ 1.5 สำหรับลื่นไถล'],
                                    [<span><span className="overline">X</span></span>, 'ระยะจาก Toe ถึงแนวแรงลัพธ์ = (\u03A3M_R สุทธิ - \u03A3M_O) \u00F7 \u03A3V สุทธิ'],
                                    ['e', 'ระยะเยื้องศูนย์ = B/2 - X\u0304 ค่าบวกคือเยื้องไปทาง Toe ค่าลบคือเยื้องไปทาง Heel'],
                                    ['B/6', 'ขอบเขต Middle-third ถ้า |e| เกินค่านี้ หน้าฐานจะสัมผัสดินไม่เต็มความกว้าง'],
                                    ['a', 'ระยะจากขอบที่รับแรงสูงสุดถึงแนวแรงลัพธ์ = ค่าน้อยกว่าระหว่าง X\u0304 กับ B - X\u0304'],
                                    [<span>B<Sub text="eff"/></span>, 'ความยาวที่ฐานสัมผัสดินจริง เท่ากับ B เมื่ออยู่ใน Middle-third หรือ 3a เมื่อหลุดออกไป'],
                                    ['โหมดการกระจายแรง', 'คางหมู = อยู่ใน Middle-third, สามเหลี่ยม = หลุดออกไป, นอกฐาน = แรงลัพธ์ตกนอกความกว้างฐาน'],
                                    [<span>q<Sub text="max"/> / q<Sub text="min"/></span>, 'หน่วยแรงอัดสูงสุดและต่ำสุดใต้ฐาน สูตรใช้ |e| เสมอ และเปลี่ยนเป็นสูตรสามเหลี่ยมเมื่อหลุด Middle-third'],
                                    ["B'", 'ความกว้างประสิทธิผล = B - 2|e| ที่มาตรฐานส่วนใหญ่กำหนดให้ใช้หากำลังแบกทาน (โปรแกรมแสดงค่าให้ แต่ยังไม่ได้นำไปคำนวณต่อ)']
                                ]} />

                                <GlossBlock title="10. เสาเข็ม" wide items={[
                                    [<span>S<Sub text="L"/></span>, 'ระยะห่างระหว่างเสาเข็มตามแนวยาวของกำแพง ใช้แปลงแรงต่อเมตรเป็นแรงต่อ 1 ช่วงเสาเข็ม'],
                                    ['N', 'จำนวนแถวเสาเข็มในแนวขวาง (แกน X)'],
                                    [<span>x<Sub text="i"/></span>, 'ระยะจาก Toe ถึงแถวเสาเข็มที่ i'],
                                    [<span>X<Sub text="CG"/></span>, 'ตำแหน่งจุดศูนย์ถ่วงของกลุ่มเสาเข็ม'],
                                    [<span>d<Sub text="i"/></span>, 'ระยะจาก CG กลุ่มเสาเข็มถึงแถวที่ i = X_CG - x_i'],
                                    [<span>&Sigma;d&sup2;</span>, 'ผลรวมกำลังสองของ d_i ใช้ในสูตรกระจายโมเมนต์'],
                                    [<span>V<Sub text="กลุ่ม"/></span>, 'แรงแนวดิ่งที่กลุ่มเสาเข็มรับ ต่อ 1 ช่วงเสาเข็ม'],
                                    [<span>P<Sub text="กลุ่ม"/></span>, 'แรงราบที่กลุ่มเสาเข็มรับ ต่อ 1 ช่วงเสาเข็ม'],
                                    [<span>e<Sub text="p"/></span>, 'ระยะเยื้องศูนย์ของแรงลัพธ์เทียบ CG กลุ่มเสาเข็ม = X_CG - X\u0304'],
                                    [<span>M<Sub text="CG"/></span>, 'โมเมนต์รอบ CG กลุ่มเสาเข็ม = V_กลุ่ม \u00D7 e_p ต้องอ้างอิงจุดนี้เท่านั้นจึงจะเข้ากับสูตร'],
                                    [<span>P<Sub text="i"/></span>, 'แรงตามแกนในเสาเข็มแถวที่ i = V/N + M_CG \u00D7 d_i \u00F7 \u03A3d\u00B2'],
                                    ['พิกัดแรงกด / แรงถอน / แรงเฉือน', 'กำลังที่ยอมให้ของเสาเข็ม 1 ต้น แรงเฉือนควรมาจากโมดูล Broms ไม่ใช่แคตตาล็อก'],
                                    ['Full Load', 'สมมติให้เสาเข็มรับแรงทั้งหมด ไม่ให้ดินใต้ฐานช่วย เป็นวิธีมาตรฐานและปลอดภัยที่สุด'],
                                    ['Piled Raft', 'ให้ดินใต้ฐานช่วยรับ โดยแบ่งตามความแข็ง ต้องยืนยันเงื่อนไขเพิ่มหลายข้อ']
                                ]} />

                                <GlossBlock title="11. โหมด Piled Raft" wide
                                    note="แบ่งแรงด้วยความแข็ง ไม่ใช่กำลัง จึงต้องกรอกการทรุดตัวของทั้งสองระบบ แล้วโปรแกรมแปลงเป็นความแข็งเอง"
                                    items={[
                                    [<span>s<Sub text="soil"/></span>, 'การทรุดตัวของดินเมื่อรับ q_allow เต็มค่า ปกติ 25 มม. เพราะ q_allow มักนิยามจากเกณฑ์นี้'],
                                    [<span>s<Sub text="pile"/></span>, 'การทรุดตัวของเสาเข็มที่แรงใช้งาน ควรอ่านจากผลทดสอบ static load test'],
                                    [<span>k<Sub text="s"/></span>, 'โมดูลัสปฏิกิริยาของดินใต้ฐาน = q_allow \u00F7 s_soil หน่วย กก./ม.\u00B3'],
                                    [<span>K<Sub text="pile"/></span>, 'ความแข็งตามแกนของเสาเข็ม 1 ต้น = แรงใช้งาน \u00F7 s_pile หน่วย กก./ม.'],
                                    ['w(x)', 'การทรุดตัวของฐานที่ตำแหน่ง x โดยถือว่าฐานเป็นแผ่นแกร่ง = w\u2080 + \u03B8x'],
                                    [<span>w<Sub text="0"/></span>, 'การทรุดตัวที่ตำแหน่ง Toe (x = 0)'],
                                    [<span>&theta;</span>, 'การหมุนของฐานราก หน่วยเรเดียน แสดงผลเป็นอัตราส่วน 1 ต่อ n'],
                                    ['a, b', 'ขอบเขตช่วงที่ดินยังสัมผัสฐานราก ได้จากการวนซ้ำตัดช่วงที่ w ติดลบออก'],
                                    [<span>F<Sub text="soil"/></span>, 'แรงแนวดิ่งที่ดินใต้ฐานรับได้จริง'],
                                    ['สัดส่วนที่ดินรับ', 'F_soil \u00F7 V_กลุ่ม เป็นผลลัพธ์จากการแก้สมการ ไม่ใช่ค่าที่สมมติไว้ล่วงหน้า'],
                                    [<span>s<Sub text="limit"/></span>, 'ขีดจำกัดการทรุดตัวที่ยอมรับได้ ใช้ตรวจสอบผลลัพธ์'],
                                    ['ตัวคูณกำลัง กรณีดินไม่ช่วย', 'ตัวคูณพิกัดเสาเข็มที่ยอมให้ในกรณีตรวจความทนทาน ค่า 1.00 คือปลอดภัยที่สุด'],
                                    [<span>กรณี k<Sub text="s"/> = 0</span>, 'รันคู่กันเสมอ สมมติว่าดินหลุดจากใต้ฐาน ผลที่ได้จะเท่ากับโหมด Full Load พอดี'],
                                    ['ยืนยันการสัมผัส', 'ต้องติ๊กยืนยันว่าฐานจะแตะดินตลอดอายุใช้งาน ไม่ติ๊กถือว่าไม่ผ่าน'],
                                    [<span>f &times; F<Sub text="soil"/></span>, 'แรงเสียดทานประลัยที่ก้นฐาน ใช้แรงตั้งฉาก = F_soil เท่านั้น ไม่ใช่ \u03A3V ทั้งก้อน เพราะส่วนที่ถ่ายลงเข็มไม่ได้กดที่ก้นฐาน'],
                                    ['แรงเสียดทานที่นำมาใช้ได้', 'f \u00D7 F_soil หารด้วย F.S. ลื่นไถล เพราะเป็นค่าประลัย ต่างจากกำลังด้านข้างของเข็มซึ่งเป็นค่าใช้งานอยู่แล้ว'],
                                    ['แรงเฉือนต่อเข็ม กรณีออกแบบ', '(แรงผลัก - แรงเสียดทานที่ใช้ได้) \u00F7 จำนวนเข็ม'],
                                    ['แรงเฉือนต่อเข็ม กรณีทนทาน', 'แรงผลักทั้งหมด \u00F7 จำนวนเข็ม สมมติว่าไม่มีแรงเสียดทานเลย ต้องผ่านด้วย'],
                                    ['กำลังต้านลื่นไถลรวม', 'แรงเสียดทานที่ใช้ได้ + (กำลังด้านข้างของเข็ม \u00D7 จำนวนเข็ม) เป็นการตรวจลื่นไถลที่ถูกต้องสำหรับกำแพงบนเสาเข็ม']
                                ]} />

                                <GlossBlock title="12. กำลังรับแรงด้านข้างของเสาเข็ม (Broms)" wide
                                    note="ตรวจสามกลไกพร้อมกันแล้วใช้ค่าที่ต่ำที่สุด ในดินเหนียวมักถูกคุมด้วยเกณฑ์ระยะโก่ง ไม่ใช่กำลัง"
                                    items={[
                                    ['D, d', 'ขนาดหน้าตัดเสาเข็ม และขนาดรูในสำหรับเข็มกลวง'],
                                    ['I, Z', 'โมเมนต์ความเฉื่อย และโมดูลัสหน้าตัด'],
                                    [<span>f&apos;<Sub text="c"/></span>, 'กำลังอัดประลัยของคอนกรีตเสาเข็ม หน่วย ksc'],
                                    [<span>f<Sub text="pe"/></span>, 'หน่วยแรงอัดคงค้างจากลวดอัดแรง หน่วย ksc ช่วยเพิ่มโมเมนต์แตกร้าว'],
                                    [<span>E<Sub text="c"/></span>, 'โมดูลัสยืดหยุ่นของคอนกรีต = 4700\u221Af\u2032c (MPa)'],
                                    ['ตัวคูณ EI แตกร้าว', 'ลดค่า EI ลงเพราะหน้าตัดแตกร้าว ค่าปกติ 0.5'],
                                    [<span>M<Sub text="cr"/></span>, 'โมเมนต์ที่ทำให้หน้าตัดเริ่มแตกร้าว = (f_r + f_pe) \u00D7 Z'],
                                    [<span>M<Sub text="u"/></span>, 'โมเมนต์ประลัยของหน้าตัด ใช้ในสมการ Broms ประมาณเป็นตัวคูณของ M_cr'],
                                    ['k', 'โมดูลัสปฏิกิริยาด้านข้างของดินเหนียว = 67 c_u คงที่ตามความลึก'],
                                    [<span>n<Sub text="h"/></span>, 'อัตราการเพิ่มของโมดูลัสตามความลึกในดินทราย เลือกจากความแน่นและสภาพจมน้ำ'],
                                    [<span>&beta;</span>, 'ค่าคงที่ของระบบเข็ม-ดินในดินเหนียว = (k \u00F7 4EI) ยกกำลัง 0.25'],
                                    ['1/\u03B2 และ T', 'ระยะยาวลักษณะ บอกว่าแรงด้านข้างถ่ายลงดินในช่วงกี่เมตรบนสุด ความยาวเข็มที่เกินจากนี้แทบไม่ช่วย'],
                                    [<span>L<Sub text="pile"/></span>, 'ความยาวเสาเข็ม ใช้ตรวจว่าเข้าเกณฑ์เข็มยาวหรือไม่ (\u03B2L \u2265 2.5 หรือ L/T \u2265 4)'],
                                    ['การยึดหัวเข็ม', 'ยึดแน่นกับฐานรากจะโก่งน้อยกว่าหัวหมุนได้ครึ่งหนึ่ง จึงเป็นสมมติฐานเชิงตัวเลขที่สำคัญ'],
                                    ['เกณฑ์ระยะโก่ง', 'ระยะเคลื่อนตัวของหัวเข็มที่ยอมรับได้ ปกติ 6 หรือ 12 มม.'],
                                    ['F.S. ต่อ Broms', 'ส่วนความปลอดภัยที่หารกำลังประลัยของดิน'],
                                    ['p-multiplier', 'ตัวคูณลดกำลังจากผลกลุ่มเสาเข็ม ต้องกรอกเอง'],
                                    [<span>H<Sub text="defl"/></span>, 'แรงด้านข้างที่ทำให้หัวเข็มโก่งถึงเกณฑ์ที่ตั้งไว้'],
                                    [<span>H<Sub text="crack"/></span>, 'แรงด้านข้างที่ทำให้หน้าตัดเริ่มแตกร้าว'],
                                    [<span>H<Sub text="ult"/></span>, 'กำลังประลัยของดินตามสมการ Broms ก่อนหารส่วนความปลอดภัย'],
                                    [<span>H<Sub text="allow"/></span>, 'กำลังที่ใช้ได้จริง = ค่าต่ำสุดของสามกลไก คูณ p-multiplier']
                                ]} />

                                <GlossBlock title="13. การบันทึกและส่งออก" wide items={[
                                    ['บันทึกอัตโนมัติ', 'เก็บพารามิเตอร์ล่าสุดไว้ในเบราว์เซอร์เครื่องนี้ เปิดหน้าใหม่จะได้ค่าเดิม'],
                                    ['ส่งออก / นำเข้า JSON', 'เก็บพารามิเตอร์เป็นไฟล์ไว้กับแฟ้มโครงการ หรือส่งให้เพื่อนร่วมงานเปิดต่อ'],
                                    ['ค่าเริ่มต้น', 'ล้างค่าที่บันทึกไว้ทั้งหมด กลับไปใช้ค่าจากโรงงาน'],
                                    ['ส่งออก Word', 'สร้างไฟล์ .doc จากรายงานทั้งหมด แก้ไขต่อได้ ไดอะแกรมถูกแปลงเป็นรูปภาพ']
                                ]} />
                            </div>
                        </div>

                        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm text-sm text-slate-700 leading-relaxed space-y-4 print:break-inside-avoid">
                        <h3 className="font-bold text-lg text-slate-800 border-b pb-2">ที่มาของสมการทุกตัวที่ใช้ในโปรแกรม</h3>
                            <p className="text-xs text-slate-500 mt-2 mb-3 leading-snug">
                                รหัสขึ้นต้นด้วย <strong className="text-slate-700">R</strong> = มาจากทฤษฎีหรือมาตรฐานที่ตีพิมพ์
                                &nbsp;|&nbsp; รหัสขึ้นต้นด้วย <strong className="text-amber-700">J</strong> = <strong>ดุลพินิจของผู้พัฒนาโปรแกรม ไม่ใช่ข้อกำหนดจากมาตรฐาน</strong>
                                ซึ่งผู้ใช้ควรพิจารณาว่าสอดคล้องกับมาตรฐานที่ใช้บังคับในงานของท่านหรือไม่
                                &nbsp;ป้ายรหัสเดียวกันนี้ปรากฏท้ายสูตรในแท็บคำนวณ ชี้เมาส์เพื่อดูรายละเอียด
                            </p>
                            {RefsTable()}

                            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-600 leading-relaxed mb-6">
                                <strong className="text-slate-800">สิ่งที่โปรแกรมนี้ยังไม่ครอบคลุม:</strong> แรงดันดินด้านรับ (Passive) &middot; แรงยึดเกาะ c ของดินฐานราก
                                &middot; ดินถมลาดเอียง (&beta;) &middot; แรงเสียดทานระหว่างดินกับผนัง (&delta;) &middot; ดินหลายชั้น
                                &middot; แรงจากแผ่นดินไหว (Mononobe-Okabe) &middot; เสถียรภาพลาดดินโดยรวม &middot; การทรุดตัวระยะยาว
                                &middot; การออกแบบเหล็กเสริมของตัวกำแพงและฐานราก &middot; Punching shear
                                &middot; ปฏิสัมพันธ์ระหว่างเสาเข็ม (pile-soil-pile interaction) &middot; Negative skin friction
                                &middot; การวิเคราะห์ในแนวขวางกำแพง (โปรแกรมคิดเฉพาะแกน X แบบ 2 มิติ)
                            </div>

                        <h3 className="font-bold text-lg text-slate-800 border-b pb-2">คู่มือและอภิธานศัพท์เพิ่มเติม</h3>
                        <div>
                            <strong className="text-blue-700">กฎ Middle-Third:</strong><br/>
                            เพื่อป้องกันไม่ให้เกิดแรงดึง (Tension) ใต้ฐานราก ระยะเยื้องศูนย์ (e) ของแรงลัพธ์จะต้องไม่เกิน 1/6 ของความกว้างฐานรากรวม (B/6) หาก e {">"} B/6 ดินฝั่ง Heel จะไม่สัมผัสฐานราก ทำให้พื้นที่รับแรงลดลงและ q<Sub text="max"/> พุ่งสูงขึ้นมาก
                        </div>
                        <div>
                            <strong className="text-indigo-700">เสาเข็มรับแรงเฉือน (Pile Shear):</strong><br/>
                            ในกำแพงกันดินที่มีเสาเข็ม โดยทั่วไปจะสมมติให้เสาเข็มรับแรงผลักด้านข้างทั้งหมดโดยไม่คำนึงถึงแรงเสียดทานใต้ฐานราก เนื่องจากอาจเกิดการทรุดตัวของดินเดิมจนแยกออกจากฐานรากได้
                        </div>
                        <div>
                            <strong className="text-indigo-700">การจัดเรียงเสาเข็ม (Pile Arrangement):</strong><br/>
                            โปรแกรมวิเคราะห์เป็น 2D-Strip (ต่อความยาวกำแพง 1 ช่วง S<sub>L</sub>) 
                            การเพิ่มจำนวนต้นเสาเข็มในแนวแกน Y (ตามแนวยาวของกำแพง) ทำได้ง่ายๆ โดยการ <strong>"ลดระยะ S<sub>L</sub>"</strong> ลง เช่น หากต้องการให้เสาเข็มชิดกันมากขึ้น ก็ให้ลดระยะ S<sub>L</sub> แรงลัพธ์ V และ P จะลดลงตามสัดส่วน ทำให้แรงกระทำต่อเสาเข็ม 1 ต้นลดลง 
                            แต่ในแนวแกน X (ตั้งฉากกับกำแพง) คุณสามารถกดเพิ่มจำนวนแถวเสาเข็มได้ตามอิสระ โปรแกรมจะคำนวณตำแหน่ง CG ใหม่และหาแรงในเสาเข็มแต่ละแถวให้โดยอัตโนมัติ
                        </div>
                        <div>
                            <strong className="text-blue-700">การแบ่งตัวแปรมิติใหม่ (อิงตามรูป):</strong><br/>
                            โปรแกรมได้ปรับให้รองรับการป้อนค่า <strong>C, D, G, F</strong> โดยเฉพาะ โดยหากกรอกให้ G = D ฐานรากจะกลายเป็นรูปสี่เหลี่ยมมุมฉากปกติ และรายการคำนวณ W3 และ W5 (ที่เป็นส่วนประกอบของรูปสามเหลี่ยม) จะมีค่าเป็นศูนย์ไปโดยอัตโนมัติ
                        </div>
                    </div>
                </div>
            );

            return (
                <div id="report-root" className="max-w-6xl mx-auto pb-12 font-sans print:p-0 print:m-0 print:max-w-full">
                    <div className="no-print">
                        {GlobalNav()}
                    </div>
                    
                    <div className="p-4 md:p-6 print:p-0">
                        {storeMsg && (
                            <div className="mb-4 bg-slate-800 text-slate-100 text-sm rounded-lg px-4 py-2.5 shadow-lg no-print flex items-center">
                                <svg className="w-4 h-4 mr-2 text-emerald-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg>
                                {storeMsg}
                            </div>
                        )}

                        {showRestored && (
                            <div className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg px-4 py-3 no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="flex items-start">
                                    <svg className="w-5 h-5 mr-2 text-emerald-600 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>
                                    <span>โหลดพารามิเตอร์ที่บันทึกไว้ล่าสุด{savedAt ? ' (' + fmtTime(savedAt) + ')' : ''} มาใช้แล้ว</span>
                                </div>
                                <div className="flex gap-2 shrink-0">
                                    <button onClick={resetAll}
                                        className="text-xs bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 px-3 py-1.5 rounded transition">
                                        ใช้ค่าเริ่มต้นแทน
                                    </button>
                                    <button onClick={() => setShowRestored(false)}
                                        className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded transition">
                                        รับทราบ
                                    </button>
                                </div>
                            </div>
                        )}

                        <header className="mb-6 print:mb-8 print:text-center no-print">
                            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 tracking-tight">Retaining Wall Stability Analysis</h1>
                            <p className="text-slate-500 text-sm mt-1">โปรแกรมวิเคราะห์เสถียรภาพและแรงดันดินใต้ฐานรากกำแพงกันดิน (พร้อมระบบเสาเข็ม)</p>
                        </header>
                        
                        <div className="hidden print:block mb-6 border-b-2 border-slate-800 pb-3">
                            <div className="text-center">
                                <h1 className="text-2xl font-bold text-slate-800 uppercase tracking-wider">Calculation Report</h1>
                                <h2 className="text-lg font-semibold text-slate-600 mt-1">Retaining Wall Stability Analysis</h2>
                            </div>
                            <table className="mt-3 w-full text-[11px] text-slate-700 border border-slate-300">
                                <tbody>
                                    <tr>
                                        <td className="border border-slate-300 px-2 py-1 w-1/2">โครงการ: <strong>{project.name || '-'}</strong></td>
                                        <td className="border border-slate-300 px-2 py-1">วันที่พิมพ์: <strong>{new Date().toLocaleDateString('th-TH')}</strong></td>
                                    </tr>
                                    <tr>
                                        <td className="border border-slate-300 px-2 py-1">ผู้คำนวณ: <strong>{project.by || '-'}</strong></td>
                                        <td className="border border-slate-300 px-2 py-1">ผู้ตรวจสอบ: <strong>{project.checker || '-'}</strong></td>
                                    </tr>
                                </tbody>
                            </table>
                            <div className="mt-3 grid grid-cols-3 gap-3 text-[11px] text-slate-600 border-t border-slate-300 pt-2">
                                <div>โปรแกรมเวอร์ชัน: <strong>{APP_VERSION}</strong></div>
                                <div className="text-center">แรงดันดินที่ใช้: <strong>{calc.K_mode === 'k0' ? 'K\u2080 At-rest' : 'K\u2090 Active'} = {calc.Ka.toFixed(3)}</strong></div>
                                <div className="text-right">Uplift: <strong>{useUplift ? (upliftMode === 'seepage' ? 'สามเหลี่ยม' : 'เต็มค่า') : 'ไม่คิด'}</strong></div>
                            </div>
                            <div className="mt-1 text-[10px] text-slate-500 leading-snug">
                                ตรวจสอบ 2 กรณีบรรทุก (LC1 มี Surcharge จรในแรงต้าน / LC2 ไม่มี) และรายงานค่าที่วิกฤตที่สุด
                                &middot; เกณฑ์ F.S. พลิกคว่ำ {fsOtReq.toFixed(2)} / ลื่นไถล {fsSlideReq.toFixed(2)}
                                &middot; ไม่คิดแรงดันดินด้านรับ (Passive), แรงยึดเกาะ (c), การทรุดตัว, เสถียรภาพลาดดินรวม และการออกแบบเหล็กเสริม
                            </div>
                        </div>

                        {/* เมนูแท็บ ควบคุมการสลับหน้าเฉพาะบนหน้าจอ ไม่ปรินท์ */}
                        {/* จอเล็ก: เลือกแท็บด้วย dropdown เพราะแถบแท็บเห็นได้ไม่ถึง 2 แท็บ */}
                        <div className="sm:hidden mb-4 no-print">
                            <select data-tabs="1" value={activeTab} onChange={(e) => setActiveTab(e.target.value)}
                                className="w-full p-2.5 border border-slate-300 rounded-lg bg-white text-sm font-semibold text-blue-700 shadow-sm">
                                {TABS.map((tab, i) => <option key={tab.id} value={tab.id}>{(i + 1) + '. ' + tab.label}</option>)}
                            </select>
                        </div>
                        <div className="hidden sm:flex sm:flex-wrap border-b border-slate-300 mb-6 gap-1 pb-1 no-print">
                            {TABS.map(tab => (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`px-4 py-3 text-sm whitespace-nowrap flex-shrink-0 transition-colors ${activeTab === tab.id ? 'tab-active bg-white rounded-t-lg' : 'tab-inactive bg-slate-50 rounded-t-lg hover:bg-slate-100'}`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        <main className="print:flex print:flex-col print:gap-8">
                            <div className={`print:block ${activeTab === 'inputs' ? 'block' : 'hidden'}`}>{TabInputs()}</div>
                            <div className={`print:block ${activeTab === 'summary' ? 'block' : 'hidden'}`}>{TabDashboard()}</div>
                            <div className={`print:block ${activeTab === 'driving' ? 'block' : 'hidden'}`}>{TabDriving()}</div>
                            <div className={`print:block ${activeTab === 'calculations' ? 'block' : 'hidden'}`}>{TabCalculations()}</div>
                            <div className={`print:block ${activeTab === 'resisting' ? 'block' : 'hidden'}`}>{TabResisting()}</div>
                            <div className={`print:block ${activeTab === 'stability' ? 'block' : 'hidden'}`}>{TabStability()}</div>
                            <div className={`print:block ${activeTab === 'bearing' ? 'block' : 'hidden'}`}>{TabBearing()}</div>
                            <div className={`print:block ${activeTab === 'piles' ? 'block' : 'hidden'}`}>{TabPiles()}</div>
                            <div className={`print:hidden ${activeTab === 'manual' ? 'block' : 'hidden'}`}>{TabManual()}</div>
                            <div className="hidden print:block print:break-before-page">
                                <h3 className="font-bold text-lg text-slate-800 mb-2 uppercase">ที่มาของสมการ (References)</h3>
                                <p className="text-xs text-slate-600 mb-3">R = ทฤษฎีหรือมาตรฐานที่ตีพิมพ์ &nbsp;|&nbsp; J = ดุลพินิจของผู้พัฒนาโปรแกรม ผู้ใช้ควรพิจารณาว่าสอดคล้องกับมาตรฐานที่ใช้ในงานหรือไม่</p>
                                {RefsTable()}
                            </div>
                            <div className="hidden print:block break-inside-avoid mt-8">
                                <div className="grid grid-cols-2 gap-10 text-xs text-slate-700">
                                    {[['ผู้คำนวณ', project.by], ['ผู้ตรวจสอบ', project.checker]].map(s => (
                                        <div key={s[0]} className="text-center">
                                            <div className="h-14"></div>
                                            <div className="border-t border-slate-500 pt-1">ลงชื่อ ({s[1] || '..............................'})</div>
                                            <div>{s[0]}</div>
                                            <div className="mt-1">วันที่ ........ / ........ / ........</div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </main>
                    </div>
                </div>
            );
        };

        /* ═══ ErrorBoundary — ถ้า App พังระหว่าง render จะแสดงหน้านี้แทนหน้าขาว
           มีปุ่มส่งออกค่าที่บันทึกไว้ (เก็บข้อมูลก่อน) และปุ่มล้างค่าที่บันทึกไว้แล้วโหลดใหม่
           เขียนแบบ class ธรรมดา (ไม่ใช้ class field) ให้ babel-standalone@6 แปลได้ ═══ */
        class ErrorBoundary extends React.Component {
            constructor(props) {
                super(props);
                this.state = { error: null };
            }
            static getDerivedStateFromError(error) {
                return { error: error };
            }
            componentDidCatch(error, info) {
                if (window.console) console.error('[ErrorBoundary]', error, info && info.componentStack);
            }
            exportSaved() {
                var raw = null;
                try { raw = window.localStorage.getItem(STORE_KEY); } catch (e) {}
                if (!raw) { window.alert('ไม่มีค่าที่บันทึกไว้ในเบราว์เซอร์นี้'); return; }
                var blob = new Blob([raw], { type: 'application/json' });
                var url = URL.createObjectURL(blob);
                var a = document.createElement('a');
                a.href = url;
                a.download = 'retaining-wall-saved-backup.json';
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
            }
            clearSaved() {
                if (!window.confirm('ล้างค่าที่บันทึกไว้ในเบราว์เซอร์นี้ แล้วโหลดโปรแกรมใหม่ด้วยค่าเริ่มต้น?\n(ถ้ายังต้องใช้ค่าเดิม ให้กด "ส่งออกค่าที่บันทึกไว้" ก่อน)')) return;
                store.clear();
                window.location.reload();
            }
            render() {
                if (!this.state.error) return this.props.children;
                var msg = String((this.state.error && this.state.error.message) || this.state.error);
                return (
                    <div style={{ maxWidth: 720, margin: '48px auto', padding: 24, border: '1px solid #fecaca',
                        background: '#fef2f2', color: '#7f1d1d', borderRadius: 12, fontFamily: 'sans-serif', lineHeight: 1.6 }}>
                        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>โปรแกรมทำงานผิดพลาด</div>
                        <div style={{ fontSize: 13, fontFamily: 'monospace', background: '#fff', border: '1px solid #fecaca',
                            padding: 10, borderRadius: 6, marginBottom: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg}</div>
                        <div style={{ fontSize: 13, marginBottom: 16 }}>
                            สาเหตุที่พบบ่อยคือค่าที่บันทึกไว้ในเบราว์เซอร์เสียหาย
                            ให้กด "ส่งออกค่าที่บันทึกไว้" เพื่อเก็บไฟล์ไว้ก่อน แล้วกด "ล้างค่าที่บันทึกไว้"
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button type="button" onClick={() => this.exportSaved()}
                                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #7f1d1d', background: '#fff', color: '#7f1d1d', cursor: 'pointer' }}>
                                ส่งออกค่าที่บันทึกไว้</button>
                            <button type="button" onClick={() => this.clearSaved()}
                                style={{ padding: '8px 14px', borderRadius: 6, border: 0, background: '#b91c1c', color: '#fff', cursor: 'pointer' }}>
                                ล้างค่าที่บันทึกไว้</button>
                            <button type="button" onClick={() => window.location.reload()}
                                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', cursor: 'pointer' }}>
                                โหลดหน้าใหม่</button>
                        </div>
                    </div>
                );
            }
        }

        const rootEl = document.getElementById('root');
        rootEl.innerHTML = '';                       // ล้างข้อความ "กำลังโหลด" ก่อน mount
        const root = ReactDOM.createRoot(rootEl);
        root.render(<ErrorBoundary><App /></ErrorBoundary>);
