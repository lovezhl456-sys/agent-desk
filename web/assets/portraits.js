// 同一套插画头像供会话列表、对话和坐席信息使用。
const people = [
  ['#ffdfbf','#432e33','#fafaff',0],
  ['#cde3fc','#202737','#4c6ea3',1],
  ['#d4eee8','#533826','#fdab54',2],
  ['#e1dbff','#372837','#f4edff',3],
  ['#ffe9b8','#222337','#233859',4],
  ['#f8d8e2','#5a3030','#d85567',5],
  ['#dbe5fb','#31344c','#f7f8ff',6],
  ['#e2ecd1','#6a4235','#52988a',7],
  ['#d6e2ff','#22243b','#374170',8],
];
function portrait(i) {
  const [bg,hair,shirt,type]=people[i];
  const fringe=[
    'M11 33Q7 7 32 8Q54 7 54 35Q44 32 37 18Q32 28 11 33',
    'M12 30Q6 18 15 16Q13 7 29 10Q46 1 48 14Q56 16 51 32L46 29L42 20Q34 27 18 24L17 32',
    'M12 32Q6 11 32 12Q52 10 52 32L46 25L37 22Q29 30 12 32',
    'M12 32Q10 10 31 8Q54 8 50 32L44 28L42 21L39 27H25L24 21L21 28Z',
    'M12 32Q3 17 16 14Q11 10 13 6Q25 9 35 7Q56 6 50 32L46 28L43 20Q31 24 18 22L17 32',
    'M12 33Q6 13 30 11Q49 8 52 33Q36 26 30 19Q26 29 12 33',
    'M13 35L9 25Q8 17 16 16Q18 6 29 8Q43 5 45 13Q58 14 51 34L45 27L41 21Q39 26 29 27L31 22L17 28Z',
    'M12 33Q8 8 32 10Q54 10 52 33L46 30L43 23Q35 30 17 28Z',
    'M11 32Q7 9 29 9Q51 5 52 32Q44 28 40 18Q30 27 16 28L16 34',
  ][type];
  const back = [0,3,7,8].includes(i)?'<path d="M6 51Q11 41 10 28Q10 8 32 8Q54 9 54 29Q53 41 58 50Q40 61 6 51"/>':i===2?'<circle cx="33" cy="11" r="11"/>':i===5?'<circle cx="48" cy="21" r="13"/>':'';
  return `<svg class="portrait" viewBox="0 0 64 64" aria-hidden="true">
  <path fill="${bg}" d="M0 0H64V64H0z"/><g fill="${hair}">${back}</g>
  <path fill="${shirt}" d="M6 68Q8 49 31 49Q56 49 58 68Z"/>
  <path fill="#edab84" d="M26 42H38V51Q32 60 26 51Z"/>
  <g fill="#ffcba4"><circle cx="15" cy="34" r="4.8"/><circle cx="49" cy="34" r="4.8"/><rect x="15" y="13" rx="17" width="34" height="36"/></g>
  <path fill="${hair}" d="${fringe}"/>
  <g fill="#372931"><ellipse cx="25" cy="33" rx="1.7" ry="2.2"/><ellipse cx="39" cy="33" rx="1.7" ry="2.2"/></g>
  <path stroke="#ab5644" stroke-width="1.7" stroke-linecap="round" fill="none" d="M29 40Q32 43 35 40"/>
  <path stroke="#f79882" opacity=".66" stroke-width="3.5" stroke-linecap="round" d="M20 38h3M41 38h3"/>
  ${[1,4,7].includes(i)?'<g fill="none" stroke="#323245" stroke-width="1.6"><circle cx="24" cy="33" r="6"/><circle cx="40" cy="33" r="6"/><path d="M30 33h4"/></g>':''}
  ${i===8?'<path stroke="#576489" stroke-width="3" fill="none" d="M10 31C8 0 56 0 54 31V40L40 45"/><path stroke="#202943" stroke-linecap="round" stroke-width="6" d="M11 31v5M53 31v5M40 45h-3"/>':''}
  </svg>`;
}
document.querySelectorAll('[data-person]').forEach(el=>el.innerHTML=portrait(+el.dataset.person));
