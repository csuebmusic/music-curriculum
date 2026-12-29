/* ============================================================
   syllabus-tools.js
   instructor panel + PDF download for the Theory & Musicianship
   syllabi. fills the Term and Contact grids, dates the course
   schedule when the term typed is in TERMS, remembers entries per course on
   the device, and downloads the page as a PDF built by
   syllabus-pdf.js.

   one include per syllabus, just before </body>:
     <script src="syllabus-tools.js" defer></script>

   to add a term, add an entry to TERMS:
     start   first day of classes
     recess  the Monday of recess week
   weeks run Monday through Sunday, skip recess week, and end with
   finals as week 16. a Sunday deadline is the last day of its week,
   as in the instructor's companion grids.
   ============================================================ */
(function () {
  var TERMS = [
    { name: 'Spring 2027', start: '2027-01-19', recess: '2027-03-29' }
  ];

  var BASE = document.currentScript && document.currentScript.src || document.baseURI;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var OFFSET = { mon: 0, tue: 1, wed: 2, thu: 3, sun: 6 };

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  /* ---- dates ---- */
  function parse(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m || +m[1] < 2000) return null;
    return new Date(+m[1], +m[2] - 1, +m[3]);
  }
  function plus(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function monday(d) { return plus(d, -((d.getDay() + 6) % 7)); }
  function md(d) { return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function dmd(d) { return DAYS[d.getDay()] + ', ' + md(d); }
  function range(a, b) {
    return md(a) + '\u2013' + (a.getMonth() === b.getMonth() ? b.getDate() : md(b));
  }
  function nthMonday(y, month, n) {
    var first = new Date(y, month, 1);
    return new Date(y, month, 1 + ((8 - first.getDay()) % 7) + (n - 1) * 7);
  }
  function holiday(d) {
    var y = d.getFullYear();
    var list = [
      [nthMonday(y, 0, 3), 'Martin Luther King Jr. Day'],
      [new Date(y, 2, 31), 'Farmworkers Day'],
      [nthMonday(y, 8, 1), 'Labor Day'],
      [new Date(y, 10, 11), 'Veterans Day']
    ];
    for (var i = 0; i < list.length; i++) if (+list[i][0] === +d) return list[i][1];
    return '';
  }
  function weekMondays(term) {
    var start = parse(term.start);
    if (!start) return null;
    var recess = parse(term.recess);
    var skip = recess ? +monday(recess) : null;
    var out = [], d = monday(start);
    while (out.length < 16) {
      if (+d !== skip) out.push(d);
      d = plus(d, 7);
    }
    return out;
  }

  function init() {
    if (document.querySelector('.syllabus-tools')) return;          // already built
    if (!document.querySelector('#contact .info-grid')) return;     // not a syllabus page

    var h1 = document.querySelector('h1');
    var title = h1 ? h1.textContent.trim() : 'Syllabus';
    var codeMatch = title.match(/^([A-Za-z]{2,4})\s?0*([0-9]{2,4})/);
    var code = codeMatch ? (codeMatch[1].toUpperCase() + codeMatch[2]) : 'syllabus';
    var KEY = 'syllabus-contact:' + code;

    var hints = {
      'term': 'Spring 2027',
      'meets': 'MoWe 11:00 AM\u201312:40 PM',
      'room': 'MB 2089',
      'final-exam': 'day, date, time',
      'final-project': 'day, date, time',
      'instructor': 'name',
      'email': 'name@csueastbay.edu',
      'phone': '(000) 000-0000',
      'office': 'building / room',
      'office-hours': 'days / times'
    };

    function readFields(sel) {
      var out = [];
      document.querySelectorAll(sel + ' .info-row').forEach(function (row) {
        var labelEl = row.querySelector('.info-label');
        var valueEl = row.querySelector('.info-value');
        if (!labelEl || !valueEl) return;
        var label = labelEl.textContent.trim();
        var key = slug(label);
        valueEl.setAttribute('data-placeholder', valueEl.textContent);
        out.push({ key: key, label: label, row: row, span: valueEl, hint: hints[key] || '' });
      });
      return out;
    }
    var offering = readFields('#offering');
    var contact = readFields('#contact');
    var fields = offering.concat(contact);
    var finalField = offering.filter(function (f) { return /^final-/.test(f.key); })[0];

    var table = document.querySelector('.sched-table');
    var flexDays = table && table.getAttribute('data-days');
    var footer = document.querySelector('.term-stamp');
    var footerText = footer ? footer.textContent : '';

    /* ---- panel ---- */
    function inputs(list) {
      return list.map(function (f) {
        return '<label for="st-' + f.key + '">' + f.label.toLowerCase() + '</label>'
          + '<input id="st-' + f.key + '" type="text" autocomplete="off"'
          + (f.hint ? ' placeholder="' + f.hint + '"' : '') + '>';
      }).join('');
    }
    var aside = document.createElement('aside');
    aside.className = 'syllabus-tools no-print';
    aside.setAttribute('aria-label', 'syllabus details');
    aside.innerHTML = '<h2>term and meeting times</h2>'
      + '<p class="st-hint">fill these in, then download a PDF. the term dates the schedule. '
      + 'entries stay on this device.</p>'
      + inputs(offering)
      + '<h2>instructor details</h2>' + inputs(contact)
      + '<div class="st-actions"><button id="st-download" type="button">download pdf</button>'
      + '<div class="st-note st-warn" id="st-notes"></div>'
      + '<div class="st-note" id="st-blank"></div>'
      + '<div class="st-saved" id="st-saved" role="status"></div></div>';
    document.body.insertBefore(aside, document.body.firstChild);

    function $(id) { return document.getElementById('st-' + id); }
    function put(f, v) {
      f.span.textContent = v || f.span.getAttribute('data-placeholder');
      f.span.classList.toggle('is-empty', !v);
      f.row.classList.toggle('is-blank', !v);
    }

    function value(f) { return $(f.key).value.trim(); }
    function currentTerm() {
      return TERMS.filter(function (t) { return slug(t.name) === slug($('term').value); })[0] || null;
    }
    function meetsTueThu() {
      var v = $('meets').value;
      return /tu|th|\btr\b/i.test(v) && !/mo|we|mw/i.test(v);
    }

    /* ---- schedule ---- */
    function dateSchedule(term) {
      if (!table) return [];
      table.querySelectorAll('.wk-dates, .week-note, tr.recess').forEach(function (el) { el.remove(); });
      var weeks = term && weekMondays(term);
      var recess = weeks && parse(term.recess);
      var tueThu = flexDays && meetsTueThu();
      var conflicts = [];

      table.querySelectorAll('td.wk').forEach(function (cell) {
        var n = +cell.getAttribute('data-week');
        var row = cell.parentNode;
        var mon = weeks && weeks[n - 1];

        row.querySelectorAll('.due-item').forEach(function (item) {
          var key = item.getAttribute('data-day');
          if (key === 'final') {
            item.textContent = (finalField && value(finalField)) || 'Finals week';
            return;
          }
          var label = item.querySelector('.due-day');
          var text = item.textContent.slice(label.textContent.length).trim();
          label.textContent = key.split(' ').map(function (k) {
            if (tueThu) k = { mon: 'tue', wed: 'thu' }[k] || k;
            if (!mon) return k.charAt(0).toUpperCase() + k.slice(1);
            var d = plus(mon, OFFSET[k]);
            if (holiday(d) && /\(in class\)/.test(text)) {
              conflicts.push(text.replace(' (in class)', '') + ' falls on ' + holiday(d) + ' (' + dmd(d) + ').');
            }
            return dmd(d);
          }).join(' and ');
        });
        if (!mon) return;

        var dates = document.createElement('span');
        dates.className = 'wk-dates';
        dates.textContent = range(mon, plus(mon, n === 16 ? 5 : 6));
        cell.appendChild(dates);

        for (var i = 0; i < 5; i++) {
          var name = holiday(plus(mon, i));
          if (!name) continue;
          var note = document.createElement('span');
          note.className = 'week-note';
          note.textContent = 'No class ' + dmd(plus(mon, i)) + ': ' + name + '.';
          cell.nextElementSibling.appendChild(note);
        }

        if (recess && n > 1 && +plus(mon, -7) === +monday(recess)) {
          var tr = document.createElement('tr');
          tr.className = 'recess';
          var td = document.createElement('td');
          td.colSpan = row.cells.length;
          td.textContent = 'Recess, ' + range(plus(mon, -7), plus(mon, -3)) + '. No classes.';
          tr.appendChild(td);
          row.parentNode.insertBefore(tr, row);
        }
      });
      return conflicts;
    }

    function render() {
      var term = currentTerm();
      var name = $('term').value.trim();
      fields.forEach(function (f) { put(f, value(f)); });
      if (footer) footer.textContent = name || footerText;
      document.body.classList.toggle('has-term', !!name);

      var notes = dateSchedule(term);
      if (name && !term) notes.push('no dates on file for this term: the schedule shows weekdays only.');
      $('notes').textContent = notes.join(' ');
      var blank = fields.filter(function (f) { return !value(f); }).map(function (f) { return f.label.toLowerCase(); });
      $('blank').textContent = blank.length
        ? 'still blank: ' + blank.join(', ') + '.' + (name ? ' blank lines are left out of the PDF.' : '') : '';
    }

    /* ---- storage ---- */
    var flashTimer;
    function save() {
      var data = {};
      fields.forEach(function (f) { data[f.key] = $(f.key).value; });
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
        $('saved').textContent = 'saved on this device';
        clearTimeout(flashTimer);
        flashTimer = setTimeout(function () { $('saved').textContent = ''; }, 1600);
      } catch (e) { /* storage unavailable */ }
    }
    try {
      var saved = JSON.parse(localStorage.getItem(KEY)) || {};
      fields.forEach(function (f) { $(f.key).value = saved[f.key] || ''; });
    } catch (e) { /* storage unavailable */ }
    render();
    aside.addEventListener('input', function () { render(); save(); });

    /* ---- pdf: the builder loads when the panel is first used ---- */
    var ready;
    function loadBuilder() {
      if (!ready) {
        var files = window.buildSyllabusPdf ? [] : ['pdf/pdfkit.min.js', 'pdf/fonts.js', 'syllabus-pdf.js'];
        ready = files.reduce(function (before, file) {
          return before.then(function () {
            return new Promise(function (resolve, reject) {
              var s = document.createElement('script');
              s.src = new URL(file, BASE).href;
              s.onload = resolve;
              s.onerror = function () { reject(new Error(file)); };
              document.head.appendChild(s);
            });
          });
        }, Promise.resolve());
        ready.catch(function () { ready = null; });
      }
      return ready;
    }
    aside.addEventListener('focusin', function () { loadBuilder().catch(function () {}); });

    $('download').addEventListener('click', function () {
      var button = this;
      var name = title.replace(/\s*\u2014\s*/, ' ') + ($('term').value.trim() ? ' ' + $('term').value.trim() : '') + ' syllabus';
      button.disabled = true;
      button.textContent = 'building pdf\u2026';
      loadBuilder().then(function () { return window.buildSyllabusPdf(); }).then(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name.replace(/[^\w\u00c0-\u024f .-]+/g, ' ').replace(/ +/g, ' ') + '.pdf';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
        $('saved').textContent = 'pdf downloaded';
      }).catch(function () {
        $('saved').textContent = 'the pdf could not be built. reload the page and try again.';
      }).then(function () {
        button.disabled = false;
        button.textContent = 'download pdf';
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
