/**
 * The little Markdown the agent writes, as HTML: paragraphs, headings, lists,
 * tables, bold, italic, code and links. Everything is escaped first and only
 * the tags below are ever added, so an answer cannot put its own HTML or
 * script on the page. Links open only http(s) addresses.
 */
(function (root) {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** Code and links are put aside while bold and italic are marked, so a * or _ inside them stays as it is. */
  function inline(raw) {
    var kept = [];
    var keep = function (html) { kept.push(html); return '\u0000' + (kept.length - 1) + '\u0000'; };
    var link = function (url, label) { return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>'; };
    return esc(String(raw).replace(/\u0000/g, ''))
      .replace(/`([^`]+)`/g, function (_, c) { return keep('<code>' + c + '</code>'); })
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s()]+)\)/g, function (_, label, url) { return keep(link(url, label)); })
      .replace(/https?:\/\/[^\s<\u0000]+/g, function (url) {
        var tail = (/(?:[.,;:!?)]|&quot;|&#39;|&gt;)+$/.exec(url) || [''])[0];
        var clean = url.slice(0, url.length - tail.length);
        return keep(link(clean, clean)) + tail;
      })
      .replace(/\*\*(?=\S)([^\u0001]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*(?=\S)([^*]*?\S)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>')
      .replace(/\u0000(\d+)\u0000/g, function (_, i) { return kept[i]; });
  }

  var BULLET = /^(\s*)[-*•]\s+(.*)$/;
  var NUMBER = /^(\s*)(\d+)[.)]\s+(.*)$/;
  var TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  var HEADING = /^(#{1,4})\s+(.*)$/;

  function cells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }

  function isNumber(text) { return /^[₹$]?\s?-?[\d,]+(\.\d+)?\s*(%|kg|pcs|nos)?$/i.test(text); }

  function render(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var out = [];
    var i = 0;

    function list(indent) {
      var ordered = NUMBER.test(lines[i]);
      var items = [];
      var start = ordered ? Number(NUMBER.exec(lines[i])[2]) : 1;
      while (i < lines.length) {
        var m = BULLET.exec(lines[i]) || NUMBER.exec(lines[i]);
        if (!m) {
          // A blank line between items, or a line that carries on the one above.
          if (!lines[i].trim() && i + 1 < lines.length && (BULLET.test(lines[i + 1]) || NUMBER.test(lines[i + 1]))) { i++; continue; }
          if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) { items[items.length - 1] += '<br>' + inline(lines[i].trim()); i++; continue; }
          break;
        }
        var depth = m[1].length;
        if (depth < indent) break;
        if (depth > indent + 1 && items.length) { items[items.length - 1] += list(depth); continue; }
        if (NUMBER.test(lines[i]) !== ordered) break;
        items.push(inline(m[m.length - 1]));
        i++;
      }
      var tag = ordered ? 'ol' : 'ul';
      return '<' + tag + (ordered && start !== 1 ? ' start="' + start + '"' : '') + '>'
        + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</' + tag + '>';
    }

    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }

      if (/^\s*```/.test(line)) {
        var code = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
        i++;
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      if (line.indexOf('|') > -1 && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
        var head = cells(line);
        var body = [];
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') > -1) body.push(cells(lines[i++]));
        out.push('<div class="table-wrap" tabindex="0"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('')
          + '</tr></thead><tbody>' + body.map(function (r) {
            return '<tr>' + head.map(function (_, k) { var c = r[k] || ''; return '<td' + (isNumber(c) ? ' class="num"' : '') + '>' + inline(c) + '</td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>');
        continue;
      }
      var h = HEADING.exec(line);
      if (h) { out.push('<h3>' + inline(h[2]) + '</h3>'); i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (BULLET.test(line) || NUMBER.test(line)) {
        out.push(list((BULLET.exec(line) || NUMBER.exec(line))[1].length));
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() && !BULLET.test(lines[i]) && !NUMBER.test(lines[i]) && !HEADING.test(lines[i]) && !/^\s*```/.test(lines[i])
        && !(para.length && lines[i].indexOf('|') > -1 && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]))) {
        para.push(inline(lines[i].trim()));
        i++;
      }
      out.push('<p>' + para.join('<br>') + '</p>');
    }
    return out.join('');
  }

  root.Markdown = { render: render, esc: esc };
})(typeof window === 'undefined' ? globalThis : window);
