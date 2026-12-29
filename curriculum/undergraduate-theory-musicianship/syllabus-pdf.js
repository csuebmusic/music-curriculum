/* ============================================================
   syllabus-pdf.js
   builds the syllabus PDF in the browser from the page itself.
   syllabus-tools.js loads this file, pdf/pdfkit.min.js, and
   pdf/fonts.js when the panel is first used, then calls
     buildSyllabusPdf() -> Promise<Blob>

   the page is read block by block (headings, paragraphs, lists,
   boxes, tables), laid out on letter pages, and tagged for screen
   readers. headings stay with the text that follows, table rows
   and short boxes stay whole, and the schedule header repeats.
   ============================================================ */
(function () {
  var PAGE = { w: 612, h: 792, x: 54, top: 54, bottom: 736 };
  var WIDTH = PAGE.w - PAGE.x * 2;
  var C = { ink: '#1B1C1E', soft: '#5E6166', rule: '#DEDEDA', accent: '#6E1F2A', tint: '#F7ECED', stripe: '#FAF9F7', canvas: '#F2F2F0' };
  var KEEP = 330;                                  // boxes and tables up to this height stay on one page

  window.buildSyllabusPdf = function () {
    return new Promise(function (resolve, reject) {
      var main = document.querySelector('main');
      var hasTerm = document.body.classList.contains('has-term');
      var title = main.querySelector('h1').textContent.replace(/\s*\u2014\s*/, ', ').trim();
      var stamp = main.querySelector('.term-stamp');
      stamp = stamp ? stamp.textContent.trim() : '';

      var doc = new window.PDFDocument({
        size: 'LETTER', margin: 0, bufferPages: true, autoFirstPage: false,
        pdfVersion: '1.7', tagged: true, lang: 'en-US', displayTitle: true,
        info: { Title: title + (stamp ? ', ' + stamp : '') + ', syllabus', Author: 'CSU East Bay, Department of Music and Performing Arts' }
      });
      var chunks = [];
      doc.on('data', function (c) { chunks.push(c); });
      doc.on('end', function () { resolve(new Blob(chunks, { type: 'application/pdf' })); });
      doc.on('error', reject);
      var F = window.SYLLABUS_FONTS;
      Object.keys(F).forEach(function (k) {
        var bin = atob(F[k]), a = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
        doc.registerFont(k, a.buffer);
      });

      var root = doc.struct('Document');
      doc.addStructure(root);
      function el(type, parent) { var e = doc.struct(type); (parent || root).add(e); return e; }

      /* ---- text: runs -> words -> lines ---- */
      var isLower = false;
      function runs(node, st, out) {
        out = out || []; st = st || {};
        Array.prototype.forEach.call(node.childNodes, function (n) {
          if (n.nodeType === 3) {
            var t = n.nodeValue.replace(/[ \t\r\n]+/g, ' ').replace(/\u2077/g, '\u00017\u0002');
            t.split(/(\u0001.*?\u0002)/).forEach(function (p) {
              if (!p) return;
              var s = Object.assign({}, st, { t: p });
              if (p.charAt(0) === '\u0001') { s.t = p.slice(1, -1); s.sup = true; }
              out.push(s);
            });
            return;
          }
          if (n.nodeType !== 1) return;
          if (n.tagName === 'BR') { out.push({ br: true }); return; }
          var css = n.getAttribute('style') || '', s2 = Object.assign({}, st);
          if (/^(STRONG|B)$/.test(n.tagName)) s2.b = true;
          if (/^(EM|I)$/.test(n.tagName)) s2.i = true;
          if (n.tagName === 'SUP') s2.sup = true;
          if (n.tagName === 'A') { s2.href = n.href; s2.color = C.accent; }
          if (/Courier/.test(css) || n.tagName === 'CODE') { s2.m = true; s2.k = 0.88; }
          if (/--muted/.test(css)) s2.color = C.soft;
          runs(n, s2, out);
        });
        return out;
      }
      function font(s) { return s.m ? (s.b ? 'mono-bold' : 'mono') : s.i ? 'serif-italic' : s.b ? 'serif-bold' : 'serif'; }
      function measure(s, t) { return doc.font(s.font).fontSize(s.size).widthOfString(t); }

      function layout(rs, size, width, o) {
        o = o || {};
        var words = [], cur = [];
        function flush(space) { if (cur.length) words.push({ segs: cur, space: space }); cur = []; }
        rs.forEach(function (r) {
          if (r.br) { flush(false); words.push({ br: true }); return; }
          var s = Object.assign({}, o.style, r);
          s.size = size * (s.k || 1) * (s.sup ? 0.68 : 1); s.font = font(s); s.color = r.color || (o.style && o.style.color) || C.ink;
          var t = o.lower ? r.t.toLowerCase() : r.t;
          t.split(/( )/).forEach(function (p) {
            if (p === ' ') { if (cur.length) flush(true); else if (words.length) words[words.length - 1].space = true; return; }
            p.split(/([^\s]*?[\/-](?=[^\s\/-]{2}))/).forEach(function (q) {
              if (!q) return;
              cur.push(Object.assign({}, s, { t: q.replace(/\u00a0/g, ' ') }));
              if (/[\/-]$/.test(q) && p !== q) flush(false);
            });
          });
        });
        flush(false);
        var lines = [], line = [], x = 0, gap = 0;
        function push() { while (line.length && line[line.length - 1].t === ' ') line.pop(); if (line.length) lines.push({ segs: line }); line = []; x = 0; gap = 0; }
        words.forEach(function (w) {
          if (w.br) { push(); return; }
          var ww = 0;
          w.segs.forEach(function (s) { s.w = measure(s, s.t); ww += s.w; });
          if (x && x + gap + ww > width + 0.1) push();
          if (gap && x) {
            var l = line[line.length - 1], f = w.segs[0], same = l.href && l.href === f.href;
            line.push(Object.assign({}, l, { t: ' ', w: gap, href: same ? l.href : null, sup: false }));
            x += gap;
          }
          w.segs.forEach(function (s) {
            while (s.w > width && !x && s.t.length > 1) {        // longer than a whole line
              var n = s.t.length; while (n > 1 && measure(s, s.t.slice(0, n)) > width) n--;
              line.push(Object.assign({}, s, { t: s.t.slice(0, n), w: measure(s, s.t.slice(0, n)) })); push();
              s.t = s.t.slice(n); s.w = measure(s, s.t);
            }
            line.push(s); x += s.w;
          });
          gap = w.space ? measure(w.segs[w.segs.length - 1].sup ? Object.assign({}, w.segs[w.segs.length - 1], { size: size }) : w.segs[w.segs.length - 1], ' ') : 0;
        });
        push();
        var lh = size * (o.lh || 1.45);
        lines.forEach(function (l) {
          var m = [];
          l.segs.forEach(function (s) {
            var p = m[m.length - 1];
            if (p && p.font === s.font && p.size === s.size && p.color === s.color && (p.href || null) === (s.href || null) && !p.sup === !s.sup) { p.t += s.t; p.w += s.w; }
            else m.push(Object.assign({}, s));
          });
          l.segs = m; l.h = lh; l.size = size; l.w = m.reduce(function (a, s) { return a + s.w; }, 0);
        });
        return lines;
      }

      function drawLine(l, x, y, e, tag) {
        var base = y + (l.h - l.size * 1.2) / 2 + l.size * 0.95;
        l.segs.forEach(function (s, i) {
          var owner = e;
          if (s.href && e) { owner = el('Link', e); }
          if (owner) owner.add(doc.markStructureContent(s.href ? 'Link' : tag || 'P'));
          else doc.markContent('Artifact', { type: 'Pagination' });
          doc.font(s.font).fontSize(s.size).fillColor(s.color)
            .text(s.t + (i === l.segs.length - 1 && e ? ' ' : ''), x, base - (s.sup ? l.size * 0.34 : 0), { lineBreak: false, baseline: 'alphabetic' });
          doc.endMarkedContent();
          if (s.href && e) doc.link(x, y, s.w, l.h, s.href, { structParent: owner, Contents: new String(s.t) });
          x += s.w;
        });
      }
      function artifact(fn) { doc.markContent('Artifact', { type: 'Layout' }); doc.save(); fn(); doc.restore(); doc.endMarkedContent(); }
      function hline(x, y, w, color, t) { artifact(function () { doc.moveTo(x, y).lineTo(x + w, y).lineWidth(t || 0.6).strokeColor(color).stroke(); }); }

      /* ---- blocks -> atoms (the smallest pieces that never split) ---- */
      var atoms = [], box = null, group = null, groupId = 0;
      function atom(a) { a.box = box; a.group = a.group || group; a.before = a.before || 0; atoms.push(a); return a; }
      function para(rs, size, o) {
        o = o || {};
        var x = PAGE.x + (box ? box.pad + 3 : 0) + (o.indent || 0);
        var w = WIDTH - (box ? box.pad * 2 + 3 : 0) - (o.indent || 0);
        var ls = layout(rs, size, w, o), tag = o.tag || 'P', e = o.el || (ls.length ? el(tag, o.parent) : null);
        ls.forEach(function (l, i) {
          atom({
            h: l.h, before: i ? 0 : o.before, keep: o.keep || i === 0 && ls.length > 1 || i === ls.length - 2,
            draw: function (y) { if (!i && o.mark) o.mark(y, l); drawLine(l, x, y, e, tag); }
          });
        });
      }
      function heading(node, level) {
        if (level === 2) {
          sec++;
          var num = ('0' + sec).slice(-2);
          para([{ t: num + ' ', color: C.accent, k: 0.82 }].concat(runs(node)), 12, { style: { m: true, b: true }, lower: true, tag: 'H2', before: 22, keep: true });
        } else para(runs(node), box ? 8.6 : 10, { style: { m: true, b: true, color: box ? C.accent : C.ink }, lower: true, tag: 'H3', before: box ? 0 : 12, keep: true });
      }
      function list(node) {
        var numbered = node.classList.contains('outcome-list'), L = el('L');
        Array.prototype.forEach.call(node.children, function (li, i) {
          var LI = el('LI', L), lbl = el('Lbl', LI), body = el('LBody', LI), num = li.querySelector('.outcome-num');
          var copy = li.cloneNode(true), n2 = copy.querySelector('.outcome-num');
          if (n2) n2.remove();
          var rs = runs(copy);
          if (rs[0] && rs[0].t) rs[0].t = rs[0].t.replace(/^ /, '');
          var x = PAGE.x + (box ? box.pad + 3 : 0);
          para(rs, numbered ? 10.5 : 9.4, {
            indent: numbered ? 34 : 14, before: numbered ? 5 : 2.5, tag: 'LBody', el: body,
            mark: function (y, l) {
              var m = layout(numbered ? [{ t: num.textContent, m: true, b: true, k: 0.8, color: C.accent }] : [{ t: '\u2022', color: C.accent }], l.size, 34, {})[0];
              m.h = l.h; drawLine(m, x + (numbered ? 0 : 4), y, lbl, 'Lbl');
            }
          });
        });
      }
      function boxed(node) {
        group = { id: ++groupId }; box = { id: groupId, pad: 11 };
        var from = atoms.length;
        walk(node);
        if (atoms.length > from) { atoms[from].before = 0; atoms[from].boxStart = true; atoms[atoms.length - 1].boxEnd = true; }
        box = null; group = null;
      }
      function stats(node) {
        var cards = Array.prototype.map.call(node.children, function (c) { return Array.prototype.map.call(c.children, function (d, i) { return { ls: layout(runs(d).map(function (r) { return Object.assign({}, r, { color: null, m: false, k: 1 }); }), i ? 8.8 : 17, 220, { style: i ? { color: C.soft } : { m: true, color: C.accent }, lh: 1.35 }) }; }); });
        var w = (WIDTH - 12) / 2, h = 64, es = cards.map(function () { return el('P'); });
        atom({ h: h, before: 8, draw: function (y) {
          cards.forEach(function (c, k) {
            var x = PAGE.x + k * (w + 12), yy = y + 7;
            artifact(function () { doc.rect(x, y, w, h).lineWidth(0.6).strokeColor(C.rule).stroke(); });
            c.forEach(function (d) { d.ls.forEach(function (l) { drawLine(l, x + (w - l.w) / 2, yy, es[k]); yy += l.h; }); });
          });
        } });
      }
      function info(node) {
        var rows = Array.prototype.filter.call(node.querySelectorAll('.info-row'), function (r) { return !(hasTerm && r.classList.contains('is-blank')); });
        var col = WIDTH / 2, lab = 78, cells = rows.map(function (r) {
          return { e: el('P'), a: layout([{ t: r.querySelector('.info-label').textContent.trim() }], 8.2, lab, { style: { m: true, color: C.soft } }), b: layout([{ t: r.querySelector('.info-value').textContent.trim() }], 10.5, col - lab - 10, {}) };
        });
        for (var i = 0; i < cells.length; i += 2) (function (pair, first) {
          atom({ h: Math.max.apply(null, pair.map(function (c) { return c.b.length * 15.3; })), before: first ? 5 : 3, draw: function (y) {
            pair.forEach(function (c, k) {
              var x = PAGE.x + k * col;
              c.a.forEach(function (l) { drawLine(Object.assign({}, l, { h: 15.3 }), x, y, c.e); });
              c.b.forEach(function (l, j) { drawLine(l, x + lab, y + j * 15.3, c.e); });
            });
          } });
        })(cells.slice(i, i + 2), !i);
        return cells.length;
      }
      function meta(node) {
        var x = 0, row = [], rows = [row];
        Array.prototype.forEach.call(node.children, function (m) {
          var l = layout(runs(m), 8.4, WIDTH, { style: { m: true, color: C.soft } });
          l.forEach(function (ln) { ln.segs.forEach(function (s) { if (s.font === 'mono-bold') s.color = C.ink; }); });
          if (x && (x + l[0].w > WIDTH || l.length > 1)) { row = []; rows.push(row); x = 0; }
          l.forEach(function (ln, j) { if (j) { row = []; rows.push(row); x = 0; } row.push({ l: ln, x: x, m: m }); x += ln.w + 20; });
        });
        var es = new Map();
        rows.forEach(function (r, i) {
          r.forEach(function (c) { if (!es.has(c.m)) es.set(c.m, el('P')); });
          atom({ h: 15, before: i ? 0 : 9, draw: function (y) { r.forEach(function (c) { drawLine(c.l, PAGE.x + c.x, y, es.get(c.m)); }); } });
        });
      }

      /* ---- tables ---- */
      function table(node) {
        var sched = node.classList.contains('sched-table'), heads = node.tHead.rows[0].cells, n = heads.length, W = WIDTH, cols;
        if (sched) cols = n === 3 ? [66, 0, 150] : n === 4 ? [66, 0, 74, 146] : [66, 0, 62, 62, 142];
        else if (n === 3) cols = [44, 88, 0];
        else { W = /max-width/.test(node.getAttribute('style') || '') ? 260 : WIDTH; cols = [0, 130]; }
        var fixed = cols.reduce(function (a, b) { return a + b; }, 0);
        cols = cols.map(function (c) { return c || W - fixed; });
        var T = el('Table'), head = el('THead', T), body = el('TBody', T), rightLast = !sched && n === 2;

        function paras(c, k, tr) {
          var mono = { m: true, color: C.soft };
          if (sched && c.classList.contains('wk')) {
            var d = c.querySelector('.wk-dates'), out = [{ rs: [{ t: ('0' + c.getAttribute('data-week')).slice(-2) }], size: 8.8, o: { style: mono } }];
            if (d) out.push({ rs: [{ t: d.textContent }], size: 7.6, o: { style: mono } });
            return out;
          }
          var items = c.querySelectorAll('.due-item');
          if (items.length) {
            var o2 = [];
            items.forEach(function (it, j) {
              var day = it.querySelector('.due-day'), copy = it.cloneNode(true), cd = copy.querySelector('.due-day');
              if (cd) cd.remove();
              if (day) o2.push({ rs: [{ t: day.textContent }], size: 8, o: { style: { m: true, b: true, color: C.accent } }, gap: j ? 2 : 0 });
              o2.push({ rs: [{ t: copy.textContent.trim() }], size: 9.3, o: { lh: 1.3 } });
            });
            return o2;
          }
          var copy2 = c.cloneNode(true), note = copy2.querySelector('.week-note');
          if (note) note.remove();
          var exam = tr.classList.contains('exam') && !c.classList.contains('due');
          var res = [{ rs: runs(copy2), size: exam ? 9 : sched ? 9.6 : (n === 3 && k === 2) ? 9.2 : 10, o: { lh: 1.35, lower: exam, style: exam ? { m: true, b: true, color: C.accent } : tr.classList.contains('recess') ? { i: true, color: C.soft } : (rightLast && k === 1) ? mono : {} } }];
          if (note) res.push({ rs: [{ t: note.textContent }], size: 8.6, o: { lh: 1.35, style: { i: true, color: C.soft } } });
          return res;
        }
        function row(tr, isHead) {
          var TR = el('TR', isHead ? head : body), hMax = 0, k = 0;
          var cells = Array.prototype.map.call(tr.cells, function (c) {
            var w = 0, start = k;
            for (var j = 0; j < c.colSpan; j++) w += cols[k++];
            var e = el(isHead ? 'TH' : 'TD', TR);
            if (isHead) e.dictionary.data.A = { O: 'Table', Scope: 'Column' };
            else if (c.colSpan > 1) e.dictionary.data.A = { O: 'Table', ColSpan: c.colSpan };
            var ps = isHead ? [{ rs: runs(c), size: 8.8, o: { lower: true, style: { m: true, b: true } } }] : paras(c, start, tr), h = 0;
            ps.forEach(function (p) { p.ls = layout(p.rs, p.size, w - 10, p.o); h += (p.gap || 0) + p.ls.reduce(function (a, l) { return a + l.h; }, 0); });
            hMax = Math.max(hMax, h);
            return { x: cols.slice(0, start).reduce(function (a, b) { return a + b; }, 0), w: w, ps: ps, e: e, right: rightLast && start === 1 };
          });
          var h = hMax + (isHead ? 6 : sched ? 10 : 8);
          return { h: h, draw: function (y, repeat) {
            var bg = tr.classList.contains('exam') ? C.tint : tr.classList.contains('recess') ? C.canvas : tr.classList.contains('stripe') ? C.stripe : null;
            if (bg) artifact(function () { doc.rect(PAGE.x, y, W, h).fill(bg); });
            cells.forEach(function (c) {
              var yy = y + (isHead ? 1 : sched ? 5 : 4);
              c.ps.forEach(function (p) { yy += p.gap || 0; p.ls.forEach(function (l) { drawLine(l, PAGE.x + c.x + (c.right ? c.w - 5 - l.w : 5), yy, repeat ? null : c.e, isHead ? 'TH' : 'TD'); yy += l.h; }); });
            });
            hline(PAGE.x, y + h, W, isHead ? C.accent : C.rule, isHead ? 1.2 : 0.5);
          } };
        }
        var hd = row(node.tHead.rows[0], true), rows = Array.prototype.map.call(node.tBodies[0].rows, function (r) { return row(r, false); });
        var g = sched ? null : { id: ++groupId };
        atom({ h: hd.h, before: 9, keep: true, group: g, draw: hd.draw });
        rows.forEach(function (r, i) { atom({ h: r.h, group: g, keep: i === 0 || i === rows.length - 2, repeat: hd, draw: r.draw }); });
      }

      /* ---- the page, in order ---- */
      var sec = 0;
      function walk(node) {
        Array.prototype.forEach.call(node.childNodes, function (n) {
          if (n.nodeType === 3) { if (n.nodeValue.trim()) para([{ t: n.nodeValue.replace(/\s+/g, ' ') }], 10.5, { before: 6 }); return; }
          if (n.nodeType !== 1) return;
          var c = n.classList, css = n.getAttribute('style') || '', t = n.tagName;
          if (c.contains('back-link') || c.contains('syllabus-footer') || t === 'HR' || t === 'SCRIPT') return;
          if (t === 'TABLE') return table(n);
          if (t === 'H2') return heading(n, 2);
          if (t === 'H3' || t === 'H4') return heading(n, 3);
          if (t === 'UL' || t === 'OL') return list(n);
          if (t === 'H1') return para(runs(n), 19, { style: { m: true, b: true }, tag: 'H1', before: 4, lh: 1.3 });
          if (c.contains('kicker')) return para(runs(n), 8.2, { style: { m: true, color: C.accent } });
          if (c.contains('course-sub')) return para(runs(n), 11, { style: { i: true, color: C.soft }, before: 2 });
          if (c.contains('meta-strip')) return meta(n);
          if (c.contains('info-grid')) return info(n);
          if (c.contains('ge-badge')) return para(runs(n), 8.6, { style: { m: true, b: true, color: C.accent }, before: 12, keep: true });
          if (t === 'P') {
            var fs = /font-size:\s*0?\.(\d+)rem/.exec(css), small = fs && +('0.' + fs[1]) < 0.9;
            var next = n.nextElementSibling;
            return para(runs(n), small ? 9.4 : 10.5, { before: box ? 5 : 7, style: /--muted/.test(css) ? { color: C.soft } : {}, keep: !!next && next.tagName !== 'P' && n.textContent.length < 420 });
          }
          if (/policy-block|benchmark-card/.test(n.className) || /border-left:3px/.test(css)) return boxed(n);
          if (/display:grid/.test(css)) return stats(n);
          if (t === 'SECTION' && n.querySelector('.info-grid') && hasTerm && !n.querySelector('.info-row:not(.is-blank)')) return;
          walk(n);
          if (c.contains('page-header')) atom({ h: 10, draw: function (y) { hline(PAGE.x, y + 9, WIDTH, C.accent, 1.2); } });
        });
      }

      /* ---- pages ---- */
      function paginate() {
        var sizes = {}, y = PAGE.top, open = null, gid = 0;
        atoms.forEach(function (a) { if (a.group) { a.lead = !sizes[a.group.id]; sizes[a.group.id] = (sizes[a.group.id] || 0) + a.h + a.before + (a.boxStart ? a.box.pad : 0) + (a.boxEnd ? a.box.pad : 0); } });
        function need(i) {
          var h = 0, a;
          for (; i < atoms.length; i++) {
            a = atoms[i];
            if (a.group && a.lead && sizes[a.group.id] <= KEEP) return h + sizes[a.group.id] + 8;
            h += a.before + a.h + (a.boxStart ? a.box.pad + 8 : 0) + (a.boxEnd ? a.box.pad : 0);
            if (!a.keep) return h;
          }
          return h;
        }
        function closeBox(bottom) {
          var o = open; open = null;
          if (!o) return;
          artifact(function () {
            doc.rect(PAGE.x, o.y, WIDTH, bottom - o.y).lineWidth(0.6).strokeColor(C.rule).stroke();
            doc.rect(PAGE.x, o.y, 2.5, bottom - o.y).fill(C.accent);
          });
        }
        doc.addPage();
        atoms.forEach(function (a, i) {
          var inKept = a.group && !a.lead && sizes[a.group.id] <= KEEP;
          if (y > PAGE.top && !inKept && y + need(i) > PAGE.bottom - (a.box && !a.boxEnd ? a.box.pad : 0)) {
            var more = open;
            if (open) closeBox(y + a.box.pad);
            doc.addPage(); y = PAGE.top;
            if (more && !a.boxStart) { open = { y: y }; y += a.box.pad; }
            if (a.repeat) { a.repeat.draw(y, true); y += a.repeat.h; }
          } else if (y > PAGE.top) y += a.before;
          if (a.boxStart) { if (y > PAGE.top) y += 8; open = { y: y }; y += a.box.pad; }
          a.draw(y);
          y += a.h;
          if (a.boxEnd) { closeBox(y + a.box.pad); y += a.box.pad; }
        });
        var r = doc.bufferedPageRange();
        for (var p = 0; p < r.count; p++) {
          doc.switchToPage(p);
          var L = layout([{ t: title + (stamp ? ' \u00b7 ' + stamp : '') }], 7.8, 400, { style: { m: true, color: C.soft } })[0];
          var R = layout([{ t: 'page ' + (p + 1) + ' of ' + r.count }], 7.8, 100, { style: { m: true, color: C.soft } })[0];
          hline(PAGE.x, 748, WIDTH, C.rule);
          drawLine(L, PAGE.x, 752, null); drawLine(R, PAGE.x + WIDTH - R.w, 752, null);
        }
      }

      try { walk(main); paginate(); root.end(); doc.end(); } catch (e) { reject(e); }
    });
  };
})();
