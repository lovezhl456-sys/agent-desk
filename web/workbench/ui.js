const ui = (() => {
  const $ = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const html = (text) =>
    String(text).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const icon = (name) => `<i><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#${name}"/></svg></i>`;
  const product = `<div class="product"><img src="assets/headphones.svg" alt="耳机"><div><strong>H1 无线降噪头戴式耳机</strong><div class="muted">曜石黑   × 1</div></div><strong>¥ 699.00</strong></div>`;
  let toastId;

  function toast(text) {
    $('#toast').textContent = text;
    clearTimeout(toastId);
    toastId = setTimeout(() => ($('#toast').textContent = ''), 2450);
  }

  function modal(title, body) {
    $('#dialogTitle').textContent = title;
    $('#contents').innerHTML = body;
    $('dialog').showModal();
  }
  for (const i of all('i')) i.outerHTML = icon(i.textContent);
  const renderIcon = (sel, name, text = '') => ($(sel).innerHTML = icon(name) + text);
  return { $, all, html, icon, renderIcon, product, toast, modal };
})();
