// What scrolls: on a phone the page area between the two bars (styles.css, "phone frame"), on a wide screen the document.
export const framed = () => getComputedStyle(document.body).position === 'fixed';
export const scroller = () => (framed() ? document.getElementById('page') : document.scrollingElement);
