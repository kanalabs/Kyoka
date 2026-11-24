// The Kyoka icon set. One hand: 20 px grid, 1.75 px stroke, round caps and joins, no fill.
// Each icon is a list of [tag, attributes]. `ui.jsx` draws them. Color comes from the text color.
const p = (d) => ['path', { d }];
const c = (cx, cy, r) => ['circle', { cx, cy, r }];
const r = (x, y, width, height, rx) => ['rect', { x, y, width, height, rx }];

export const ICONS = {
  check: [p('M4.5 10.6l3.6 3.6 7.4-8.2')],
  alert: [p('M10 3.4 17.4 16H2.6Z'), p('M10 8.2v3.6'), p('M10 14.1v.1')],
  copy: [r(7.2, 7.2, 9.3, 9.3, 2), p('M4.5 12.6V5.6a1.1 1.1 0 0 1 1.1-1.1h7')],
  download: [p('M10 3.6v9'), p('M6.2 9 10 12.8 13.8 9'), p('M4 16.2h12')],
  upload: [p('M10 12.8v-9'), p('M6.2 7.4 10 3.6l3.8 3.8'), p('M4 16.2h12')],
  external: [p('M8.2 4.6H5.6a1.1 1.1 0 0 0-1.1 1.1v8.7a1.1 1.1 0 0 0 1.1 1.1h8.7a1.1 1.1 0 0 0 1.1-1.1v-2.6'), p('M11.6 4.5h3.9v3.9'), p('M15.3 4.7 9.6 10.4')],
  close: [p('M5.2 5.2l9.6 9.6'), p('M14.8 5.2l-9.6 9.6')],
  chevron: [p('M5.6 8l4.4 4.4L14.4 8')],
  back: [p('M16 10H4.6'), p('M9 5.4 4.4 10 9 14.6')],
  clock: [c(10, 10, 6.8), p('M10 6.2V10l2.6 1.7')],
  image: [r(3.4, 4.4, 13.2, 11.2, 1.8), c(7.4, 8.3, 1.1), p('M3.8 13.8l3.9-3.4 3 2.6 2.2-1.8 3.3 2.8')],
  user: [c(10, 7.3, 3), p('M4.2 16.2c.8-2.9 3-4.3 5.8-4.3s5 1.4 5.8 4.3')],
  // A stamp handle: the review desk.
  stamp: [p('M8 3.6h4l-.7 5c2.6.5 4.1 1.8 4.1 3.9H4.6c0-2.1 1.5-3.4 4.1-3.9Z'), p('M4.2 16.1h11.6')],
  // A sticker with a peeled corner: the studio.
  sticker: [p('M4 5.6A1.6 1.6 0 0 1 5.6 4h8.8A1.6 1.6 0 0 1 16 5.6V11l-5 5H5.6A1.6 1.6 0 0 1 4 14.4Z'), p('M16 11h-3.4A1.6 1.6 0 0 0 11 12.6V16')],
  bag: [p('M5 7.2h10l-.8 8.8H5.8Z'), p('M7.5 7.2V6.1a2.5 2.5 0 0 1 5 0v1.1')],
  // Two overlapped coins: money and the test faucet.
  coins: [c(7.6, 10, 4.3), p('M10.6 13.1a4.3 4.3 0 1 0 0-6.2')],
  globe: [c(10, 10, 6.8), p('M3.4 10h13.2'), p('M10 3.2c2.2 2 2.2 11.6 0 13.6c-2.2-2-2.2-11.6 0-13.6Z')],
  swap: [p('M4.5 7.4h10.6'), p('M12.4 4.6l2.8 2.8-2.8 2.8'), p('M15.5 12.6H4.9'), p('M7.6 9.8l-2.8 2.8 2.8 2.8')],
};
