/* Language support. The English text in the code is also the key; sv.js holds the Swedish version of each one.
   _t('text') for plain text, _t`text ${value}` for text with values. */
(function (root) {
'use strict';
const I18n = { lang: 'en', dict: {} };
function _t(s, ...v) {
  const key = typeof s === 'string' ? s : s.reduce((a, x, i) => a + '{' + (i - 1) + '}' + x), d = I18n.dict[I18n.lang], r = d && Object.hasOwn(d, key) ? d[key] : key;
  return v.length ? r.replace(/\{(\d+)\}/g, (_, i) => v[i]) : r;
}
I18n.t = _t; root.I18n = I18n; root._t = _t;
if (typeof module !== 'undefined') module.exports = I18n;
})(typeof globalThis !== 'undefined' ? globalThis : this);
