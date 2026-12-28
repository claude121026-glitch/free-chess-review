// Small helpers shared by the home screen and the review screen.
export const $ = id => document.getElementById(id);

export const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null && k !== false));
  return n;
};

export const button = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });

export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('cr:' + k)) ?? d; } catch { return d; } },
  // Storage can be full or blocked; then things just aren't remembered.
  set(k, v) { try { localStorage.setItem('cr:' + k, JSON.stringify(v)); } catch { } },
};
