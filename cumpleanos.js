/* =====================================================
   TARJETAS DE CUMPLEAÑOS (THOT y Ama de llaves usan este mismo archivo)
   - La base de datos dice si la persona conectada tiene tarjeta pendiente
     (mi_tarjeta_cumple) y anota cuando la cierra (tarjeta_cumple_vista),
     así sale una sola vez aunque entre por el otro módulo o dispositivo.
   - Cada mes tiene su escena, colores y mensaje (CMP_MESES).
   - Género vacío en la ficha = texto neutro y animal sin accesorio.
   ===================================================== */
window.Cumple = (() => {
const CMP_FONDO = {
  1: `<g fill="#ffffff"><circle cx="30" cy="150" r="2"/><circle cx="140" cy="36" r="2"/><circle cx="410" cy="170" r="2"/><circle cx="288" cy="24" r="2"/><circle cx="52" cy="24" r="2.5"/><circle cx="395" cy="26" r="2"/><circle cx="125" cy="130" r="2"/></g><g fill="none" stroke-width="6" stroke-linecap="round"><path transform="translate(82 82) scale(1.35)" stroke="#FFD23F" d="M0-13V-34M0 13V34M13 0H34M-13 0H-34M9-9 24-24M-9-9-24-24M9 9 24 24M-9 9-24 24"/><path transform="translate(348 96) scale(1.6)" stroke="#FF6B6B" d="M0-13V-34M0 13V34M13 0H34M-13 0H-34M9-9 24-24M-9-9-24-24M9 9 24 24M-9 9-24 24"/><path transform="translate(300 40) scale(.65)" stroke="#5FE0C5" d="M0-13V-34M0 13V34M13 0H34M-13 0H-34M9-9 24-24M-9-9-24-24M9 9 24 24M-9 9-24 24"/><path transform="translate(158 42) scale(.55)" stroke="#FF9FE0" d="M0-13V-34M0 13V34M13 0H34M-13 0H-34M9-9 24-24M-9-9-24-24M9 9 24 24M-9 9-24 24"/></g><circle cx="82" cy="82" r="8" fill="#fff"/><circle cx="348" cy="96" r="9" fill="#FFD23F"/>`,
  2: `<g stroke="#ffffff" stroke-width="2" fill="none"><path d="M350 108Q340 190 372 280M395 150Q392 220 376 280M308 70Q320 190 368 280"/></g><path transform="translate(350 88) scale(2.3)" fill="#E5304F" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/><path transform="translate(397 136) scale(1.6)" fill="#FFF1C9" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/><path transform="translate(306 54) scale(1.5)" fill="#9B2F7E" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/><g fill="#ffffff"><path transform="translate(56 62) rotate(-16) scale(1.5)" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/><path transform="translate(126 96) rotate(12) scale(.8)" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/><path transform="translate(150 38) rotate(-8) scale(.6)" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/></g><path transform="translate(98 34) rotate(10) scale(.7)" fill="#E5304F" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/>`,
  3: `<circle cx="86" cy="80" r="40" fill="#FFF3C4"/><path d="M0 230Q80 160 180 232T440 200V340H0Z" fill="#F2A02E"/><g fill="#ffffff"><path d="M300 78q4-20 24-18 12-20 32-6 22-4 24 24z"/><path d="M12 150q3-14 17-13 9-14 23-4 15-3 17 17z"/></g>`,
  4: `<circle cx="350" cy="96" r="62" fill="#2B8FD1"/><path d="M300 78q12-30 40-36 14 8 4 22 18 6 6 22-14 2-18 18-14 6-20-8-12-2-12-18zM352 128q14-18 34-10 10 12-6 26-18 12-28-16zM378 62q16 4 24 18-10 8-20 0z" fill="#6CC04A"/><ellipse cx="350" cy="102" rx="84" ry="16" fill="none" stroke="#ffffff" stroke-width="4" stroke-dasharray="3 12" stroke-linecap="round" transform="rotate(-18 350 102)"/><g fill="#ffffff"><path d="M30 82q4-22 28-20 14-22 36-6 24-4 26 26z"/><path d="M120 42q3-12 15-11 8-12 20-3 13-2 14 14z"/></g><path d="M0 240Q90 180 200 244T440 214V340H0Z" fill="#8CCB5E"/>`,
  5: `<circle cx="330" cy="70" r="34" fill="#FFE27A"/><g stroke="#FFE27A" stroke-width="6" stroke-linecap="round"><path d="M330 20V10M366 34L373 27M380 70H390M294 34L287 27M280 70H270M366 106L373 113M294 106L287 113"/></g><g fill="none" stroke="#8A5A33" stroke-width="16" stroke-linecap="round"><path d="M22 340Q34 210 26 96M418 340Q406 210 414 112"/></g><g fill="#1F7A55"><path d="M26 96Q70 50 116 96Q66 82 26 96Z"/><path d="M26 96Q60 90 88 142Q48 116 26 96Z"/><path d="M26 96Q-10 50-30 90Q0 84 26 96Z"/><path d="M26 96Q40 40 84 36Q46 62 26 96Z"/><path d="M414 112Q370 66 326 116Q374 98 414 112Z"/><path d="M414 112Q382 108 356 160Q394 134 414 112Z"/><path d="M414 112Q448 66 470 106Q440 100 414 112Z"/><path d="M414 112Q404 60 366 58Q398 80 414 112Z"/></g>`,
  6: `<g fill="none" stroke="#7A5230" stroke-width="12" stroke-linecap="round"><path d="M62 290V130M62 190L36 160M62 176L88 148M372 290V110M372 180L346 150M372 168L400 138"/></g><g fill="#FFC928"><circle cx="62" cy="86" r="44"/><circle cx="26" cy="124" r="32"/><circle cx="100" cy="120" r="32"/></g><g fill="#FFE27A"><circle cx="48" cy="72" r="9"/><circle cx="84" cy="98" r="8"/><circle cx="28" cy="118" r="8"/><circle cx="108" cy="124" r="7"/></g><g fill="#F48FB1"><circle cx="372" cy="66" r="46"/><circle cx="332" cy="108" r="32"/><circle cx="414" cy="104" r="34"/></g><g fill="#FFD3E2"><circle cx="356" cy="52" r="9"/><circle cx="394" cy="80" r="8"/><circle cx="330" cy="102" r="8"/><circle cx="418" cy="108" r="8"/></g><g fill="#ffffff"><path d="M160 50q3-14 17-13 9-14 23-4 15-3 17 17z" opacity=".85"/></g>`,
  7: `<circle cx="220" cy="170" r="138" fill="#FFC145"/><circle cx="220" cy="170" r="106" fill="#FFDB73"/><path d="M352 300Q360 230 346 178L366 178Q376 230 380 300Z" fill="#6B3A20"/><path d="M356 200L318 164M362 196L400 160" stroke="#6B3A20" stroke-width="8" stroke-linecap="round"/><path d="M268 160Q276 116 330 118Q352 88 392 108Q440 104 460 160Q420 176 366 170Q310 178 268 160Z" fill="#3E7D3A"/><path d="M0 26Q110 72 220 28T440 26" fill="none" stroke="#7A2A12" stroke-width="3"/><g><path d="M20 34l28 8-18 26z" fill="#D62F3A"/><path d="M66 47l28 3-15 27z" fill="#ffffff"/><path d="M112 50l28-3-12 28z" fill="#1F6FB2"/><path d="M158 45l27-8-5 30z" fill="#2F8F55"/><path d="M238 23l28-8-6 30z" fill="#D62F3A"/><path d="M286 12l28-2-13 28z" fill="#ffffff"/><path d="M334 10l28 3-16 26z" fill="#1F6FB2"/><path d="M382 15l27 6-18 25z" fill="#2F8F55"/></g>`,
  8: `<path d="M286 340Q276 160 300 74Q316 40 356 46Q400 28 440 60V340Z" fill="#3C7A52"/><path d="M300 74Q316 40 356 46Q400 28 440 60V92Q380 66 342 84Q316 80 296 108Z" fill="#6CB85A"/><path d="M338 78H396Q392 190 402 300H328Q340 190 338 78Z" fill="#E9FBFF"/><g stroke="#9ADCEB" stroke-width="5" stroke-linecap="round"><path d="M352 98V190M368 90V160M382 110V220M358 210V280M372 190V270"/></g><circle cx="70" cy="66" r="30" fill="#FFE27A"/><g fill="#ffffff"><path d="M84 92q4-20 24-18 12-20 32-6 22-4 24 24z"/></g><path d="M0 236Q70 180 170 240T300 236V340H0Z" fill="#5FAF6A"/>`,
  9: `<g fill="#ffffff"><path d="M20 156q4-22 28-20 14-22 36-6 24-4 26 26z"/><path d="M326 128q4-20 24-18 12-20 32-6 22-4 24 24z"/></g><path d="M-6 14Q110 82 220 24T446 14" fill="none" stroke="#23343D" stroke-width="3"/><g><path d="M14 26l32 14-24 26z" fill="#123C8C"/><path d="M58 44l34 6-20 29z" fill="#ffffff"/><path d="M106 51l34-3-16 31z" fill="#D21F33"/><path d="M154 45l33-10-8 34z" fill="#ffffff"/><path d="M232 18l34-7-10 34z" fill="#123C8C"/><path d="M280 8l34 0-17 30z" fill="#ffffff"/><path d="M328 9l33 5-20 28z" fill="#D21F33"/><path d="M376 16l33 3-19 28z" fill="#123C8C"/></g><path d="M0 244Q90 190 190 246T440 220V340H0Z" fill="#7CC36A"/>`,
  10: `<g fill="none" stroke-width="7" stroke-linecap="round"><path d="M28 34q14 14 0 28t0 28 0 28" stroke="#FFD23F"/><path d="M128 22q12 12 0 24t0 24" stroke="#5FE0C5"/><path d="M304 26q12 12 0 24t0 24" stroke="#FF8A3D"/><path d="M412 24q14 14 0 28t0 28" stroke="#FF9FE0"/></g><g fill="#ffffff"><path d="M70 62V28l26-6v32a10 8 0 1 1-6-7V32l-14 3v29a10 8 0 1 1-6-2z"/><path d="M354 92V62h6v32a9 7 0 1 1-6-2z"/></g>`,
  11: `<g fill="none" stroke="#6B3F22" stroke-width="7" stroke-linecap="round"><path d="M-6 40Q70 62 158 34M446 40Q376 66 288 30"/></g><g fill="#2F7D4A"><path d="M30 50Q28 98 62 110Q68 70 30 50Z"/><path d="M84 52Q98 96 134 92Q124 58 84 52Z"/><path d="M58 50Q58 10 94 2Q98 36 58 50Z"/><path d="M150 36Q160 2 192 8Q186 36 150 36Z"/><path d="M414 50Q420 98 384 110Q376 72 414 50Z"/><path d="M356 52Q340 96 306 88Q316 56 356 52Z"/><path d="M386 50Q380 10 344 4Q342 38 386 50Z"/><path d="M296 34Q282 2 252 12Q262 38 296 34Z"/></g><g fill="#E0322B"><circle cx="24" cy="62" r="11"/><circle cx="76" cy="62" r="11"/><circle cx="66" cy="44" r="11"/><circle cx="118" cy="46" r="11"/><circle cx="136" cy="54" r="10"/><circle cx="420" cy="64" r="11"/><circle cx="372" cy="62" r="11"/><circle cx="382" cy="44" r="11"/><circle cx="326" cy="46" r="11"/><circle cx="308" cy="54" r="10"/></g><g fill="#FF9A8C"><circle cx="21" cy="58" r="3"/><circle cx="73" cy="58" r="3"/><circle cx="115" cy="42" r="3"/><circle cx="417" cy="60" r="3"/><circle cx="369" cy="58" r="3"/><circle cx="323" cy="42" r="3"/></g>`,
  12: `<g fill="#CFEFDF"><circle cx="40" cy="120" r="3"/><circle cx="110" cy="96" r="2.5"/><circle cx="320" cy="110" r="3"/><circle cx="142" cy="130" r="2.5"/><circle cx="290" cy="82" r="2.5"/><circle cx="24" cy="180" r="2.5"/><circle cx="416" cy="112" r="3"/></g><path d="M-6 12Q110 90 220 22T446 12" fill="none" stroke="#0A3B30" stroke-width="4"/><g><circle cx="30" cy="38" r="10" fill="#FF5A4E"/><circle cx="76" cy="58" r="10" fill="#FFD23F"/><circle cx="124" cy="58" r="10" fill="#6FD3F5"/><circle cx="168" cy="46" r="10" fill="#FF9FE0"/><circle cx="262" cy="18" r="10" fill="#FFD23F"/><circle cx="308" cy="16" r="10" fill="#FF5A4E"/><circle cx="356" cy="18" r="10" fill="#6FD3F5"/><circle cx="404" cy="22" r="10" fill="#FFD23F"/></g>`
};
const CMP_FRENTE = {
  1: `<path d="M318 312L346 236Q366 230 376 248L344 318Q328 322 318 312Z" fill="#FFD23F"/><path d="M330 280L362 292L354 308L324 296ZM340 252L371 264L366 276L335 266Z" fill="#E5304F"/><ellipse cx="361" cy="240" rx="17" ry="9" transform="rotate(24 361 240)" fill="#B8860B"/><g stroke-width="6" stroke-linecap="round" fill="none"><path d="M372 226q14-12 8-28" stroke="#5FE0C5"/><path d="M362 222q-4-16 6-26" stroke="#FF9FE0"/><path d="M384 236q18-2 26-16" stroke="#FFD23F"/></g><g fill="#fff"><circle cx="396" cy="196" r="5"/><circle cx="348" cy="204" r="4"/><circle cx="408" cy="244" r="5"/></g>`,
  2: `<g transform="rotate(5 370 288)"><rect x="328" y="262" width="86" height="56" rx="6" fill="#ffffff"/><path d="M330 266L371 296L412 266" fill="none" stroke="#F3A6B3" stroke-width="4"/><path transform="translate(371 298) scale(.95)" fill="#E5304F" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/></g>`,
  3: `<path d="M282 214H424L414 262H292Z" fill="#E4572E"/><path d="M282 214H424L422 224H284Z" fill="#1F6FB2"/><g fill="#FFD23F"><circle cx="304" cy="240" r="6"/><circle cx="400" cy="240" r="6"/></g><g fill="#6CC04A"><circle cx="306" cy="206" r="15"/><circle cx="398" cy="206" r="15"/></g><g fill="#B44FC0"><circle cx="328" cy="200" r="14"/><circle cx="378" cy="200" r="14"/></g><g fill="#ffffff"><circle cx="353" cy="196" r="16"/></g><circle cx="353" cy="196" r="6" fill="#FFD23F"/><circle cx="353" cy="276" r="47" fill="#7A2A12"/><circle cx="353" cy="276" r="41" fill="#E4572E"/><g fill="#FFD23F"><path d="M353 276L341 240Q353 230 365 240Z"/><path d="M353 276L341 240Q353 230 365 240Z" transform="rotate(60 353 276)"/><path d="M353 276L341 240Q353 230 365 240Z" transform="rotate(120 353 276)"/><path d="M353 276L341 240Q353 230 365 240Z" transform="rotate(180 353 276)"/><path d="M353 276L341 240Q353 230 365 240Z" transform="rotate(240 353 276)"/><path d="M353 276L341 240Q353 230 365 240Z" transform="rotate(300 353 276)"/></g><g fill="#1F6FB2"><circle cx="353" cy="246" r="5"/><circle cx="379" cy="261" r="5"/><circle cx="379" cy="291" r="5"/><circle cx="353" cy="306" r="5"/><circle cx="327" cy="291" r="5"/><circle cx="327" cy="261" r="5"/></g><circle cx="353" cy="276" r="13" fill="#ffffff"/><circle cx="353" cy="276" r="7" fill="#2F8F55"/>`,
  4: `<path d="M366 270Q362 240 368 214" fill="none" stroke="#2F7D4A" stroke-width="7" stroke-linecap="round"/><path d="M367 236Q326 238 322 200Q362 198 367 236Z" fill="#3FA34D"/><path d="M368 220Q374 180 414 186Q410 224 368 220Z" fill="#57BF5E"/><path d="M330 266H402L392 322H340Z" fill="#D9632B"/><rect x="324" y="258" width="84" height="16" rx="5" fill="#F07F45"/><path transform="translate(366 304) scale(.8)" fill="#ffffff" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/>`,
  5: `<path d="M30 196L96 254M410 196L344 254" stroke="#FFF3DC" stroke-width="5" stroke-linecap="round"/><path d="M92 250Q220 330 348 250Q330 330 220 332Q110 330 92 250Z" fill="#FF6B4A"/><path d="M98 268Q220 340 342 268L336 282Q220 346 104 282Z" fill="#FFD23F"/><path d="M112 295Q220 344 328 295L318 306Q220 346 122 306Z" fill="#1F6FB2"/>`,
  6: `<ellipse cx="358" cy="318" rx="58" ry="20" fill="#7A5230"/><path d="M358 312V232" stroke="#5E8C31" stroke-width="7" stroke-linecap="round"/><path d="M358 264Q318 262 316 226Q356 226 358 264Z" fill="#3FA34D"/><path d="M358 246Q362 206 402 212Q398 248 358 246Z" fill="#57BF5E"/><path d="M358 236Q336 212 356 190Q376 212 358 236Z" fill="#3FA34D"/><path d="M410 320V252" stroke="#C98A4B" stroke-width="8" stroke-linecap="round"/><path d="M398 246H422" stroke="#C98A4B" stroke-width="9" stroke-linecap="round"/><path d="M398 292H422V312Q410 334 398 312Z" fill="#8FA2AD"/>`,
  7: `<g stroke="#5B2A14" stroke-width="8" stroke-linecap="round"><path d="M276 262L266 324M418 262L428 324"/></g><g fill="#D9A05B"><rect x="276" y="258" width="14" height="50" rx="7"/><rect x="296" y="258" width="14" height="46" rx="7"/><rect x="316" y="258" width="14" height="42" rx="7"/><rect x="336" y="258" width="14" height="38" rx="7"/><rect x="356" y="258" width="14" height="34" rx="7"/><rect x="376" y="258" width="14" height="30" rx="7"/><rect x="396" y="258" width="14" height="26" rx="7"/></g><rect x="262" y="250" width="164" height="14" rx="5" fill="#5B2A14"/><g><rect x="268" y="226" width="17" height="32" rx="4" fill="#A6502A"/><rect x="288" y="228" width="17" height="30" rx="4" fill="#C46A35"/><rect x="308" y="230" width="17" height="28" rx="4" fill="#A6502A"/><rect x="328" y="232" width="17" height="26" rx="4" fill="#C46A35"/><rect x="348" y="234" width="17" height="24" rx="4" fill="#A6502A"/><rect x="368" y="236" width="17" height="22" rx="4" fill="#C46A35"/><rect x="388" y="238" width="17" height="20" rx="4" fill="#A6502A"/><rect x="408" y="240" width="15" height="18" rx="4" fill="#C46A35"/></g><g stroke="#ffffff" stroke-width="4" stroke-linecap="round"><path d="M296 222L322 190M352 230L386 198"/></g><circle cx="296" cy="222" r="8" fill="#D62F3A"/><circle cx="352" cy="230" r="8" fill="#1F6FB2"/>`,
  8: `<ellipse cx="364" cy="306" rx="70" ry="18" fill="#BDEFF7"/><g fill="#ffffff"><circle cx="330" cy="298" r="10"/><circle cx="350" cy="292" r="13"/><circle cx="376" cy="294" r="12"/><circle cx="398" cy="300" r="10"/></g><path d="M314 322V250" stroke="#7A5230" stroke-width="9" stroke-linecap="round"/><path d="M262 226H354L372 243L354 260H262Z" fill="#A8713F"/><text x="312" y="241" text-anchor="middle" font-family="'Baloo 2', sans-serif" font-weight="800" font-size="13" fill="#ffffff">Sendero a</text><text x="312" y="254" text-anchor="middle" font-family="'Baloo 2', sans-serif" font-weight="800" font-size="13" fill="#ffffff">la fiesta</text>`,
  9: `<path d="M330 330V196" stroke="#8A5A33" stroke-width="6" stroke-linecap="round"/><path d="M330 192h72v60h-72z" fill="#123C8C"/><path d="M330 202h72v40h-72z" fill="#fff"/><path d="M330 212h72v20h-72z" fill="#D21F33"/><path d="M352 282L380 256L408 282Z" fill="#D21F33"/><rect x="356" y="282" width="48" height="42" rx="3" fill="#FFF3C4"/><rect x="364" y="290" width="13" height="13" fill="#FFB21F"/><rect x="383" y="290" width="13" height="13" fill="#FFB21F"/><rect x="373" y="308" width="14" height="16" fill="#123C8C"/><path d="M352 282H408" stroke="#123C8C" stroke-width="5" stroke-linecap="round"/>`,
  10: `<path d="M296 330L306 262H354L364 330Z" fill="#1F9BD1"/><g fill="#FFD23F"><circle cx="318" cy="306" r="5"/><circle cx="340" cy="296" r="5"/><circle cx="336" cy="318" r="5"/></g><path d="M300 190Q284 168 292 146Q312 156 316 180ZM360 190Q376 168 368 146Q348 156 344 180Z" fill="#FFF3C4"/><ellipse cx="330" cy="222" rx="42" ry="50" fill="#E0322B"/><g fill="#ffffff"><circle cx="314" cy="212" r="11"/><circle cx="346" cy="212" r="11"/></g><circle cx="316" cy="214" r="5" fill="#23343D"/><circle cx="344" cy="214" r="5" fill="#23343D"/><path d="M300 196l22 6M360 196l-22 6" stroke="#6B0F12" stroke-width="6" stroke-linecap="round"/><path d="M308 238Q330 266 352 238Z" fill="#6B0F12"/><path d="M314 240l6 9 6-9zM334 240l6 9 6-9z" fill="#fff"/><path d="M330 220l-7 12h14z" fill="#B31F1F"/><path d="M366 336L372 292H416L424 336Z" fill="#FF8A3D"/><ellipse cx="396" cy="258" rx="33" ry="40" fill="#FFF8E6"/><g fill="#23343D"><circle cx="384" cy="252" r="10"/><circle cx="408" cy="252" r="10"/><path d="M396 264l-5 8h10z"/></g><path d="M380 280H412M388 275V286M396 275V286M404 275V286" stroke="#23343D" stroke-width="3" stroke-linecap="round"/><g fill="#FF9FE0"><circle cx="372" cy="228" r="8"/><circle cx="396" cy="219" r="9"/><circle cx="420" cy="228" r="8"/></g>`,
  11: `<g fill="none" stroke="#A8713F" stroke-width="9" stroke-linecap="round"><path d="M306 326V186H412V326M296 326H422"/></g><path d="M334 188H384L366 262Q359 272 352 262Z" fill="#8A5A33"/><path d="M334 188H384L381 202H337Z" fill="#FFF3DC"/><path d="M359 268V286" stroke="#4A2614" stroke-width="5" stroke-linecap="round"/><path d="M334 286H384V312Q384 322 374 322H344Q334 322 334 312Z" fill="#ffffff"/><path d="M384 292Q402 292 400 304Q398 314 384 312" fill="none" stroke="#ffffff" stroke-width="6"/><path transform="translate(359 307) scale(.65)" fill="#E0322B" d="M0 9C-24-10-12-28 0-15C12-28 24-10 0 9Z"/>`,
  12: `<rect x="360" y="300" width="18" height="24" fill="#7A5230"/><path d="M369 136L406 196H388L418 246H398L430 304H308L340 246H320L350 196H332Z" fill="#3FA34D"/><path d="M369 114l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" fill="#FFD23F"/><g><circle cx="358" cy="196" r="7" fill="#FF5A4E"/><circle cx="382" cy="214" r="7" fill="#FFD23F"/><circle cx="352" cy="240" r="7" fill="#6FD3F5"/><circle cx="394" cy="262" r="7" fill="#FF9FE0"/><circle cx="364" cy="272" r="7" fill="#FF5A4E"/><circle cx="332" cy="284" r="7" fill="#FFD23F"/><circle cx="408" cy="290" r="7" fill="#6FD3F5"/></g><rect x="282" y="284" width="46" height="40" rx="4" fill="#E0322B"/><path d="M301 284h8v40h-8z" fill="#FFE27A"/><path d="M305 284Q286 276 292 266Q302 264 305 284Q308 264 318 266Q324 276 305 284Z" fill="#FFE27A"/>`
};
const CMP_ANIMAL = {
  perezoso: `<g><ellipse cx="0" cy="38" rx="44" ry="44" fill="#A98159"/><ellipse cx="0" cy="44" rx="28" ry="31" fill="#D9BB92"/><ellipse cx="-26" cy="74" rx="18" ry="10" fill="#8F6A45"/><ellipse cx="26" cy="74" rx="18" ry="10" fill="#8F6A45"/><path d="M-34 22Q-66 14-64-18M34 22Q62 32 48 56" fill="none" stroke="#A98159" stroke-width="20" stroke-linecap="round"/><g stroke="#FFF3DC" stroke-width="5" stroke-linecap="round"><path d="M-71-27l-3-12M-64-28v-13M-57-27l3-12M42 63l-8 8M49 66l-4 10M56 64l2 10"/></g><circle cx="0" cy="-20" r="45" fill="#B98F63"/><ellipse cx="0" cy="-14" rx="36" ry="30" fill="#F4E2C4"/><path d="M-12-62Q-6-74 0-64Q8-76 12-62Z" fill="#B98F63"/><ellipse cx="-19" cy="-16" rx="14" ry="9" transform="rotate(-24 -19 -16)" fill="#6B4A2F"/><ellipse cx="19" cy="-16" rx="14" ry="9" transform="rotate(24 19 -16)" fill="#6B4A2F"/><circle cx="-15" cy="-18" r="6" fill="#1A1A1A"/><circle cx="15" cy="-18" r="6" fill="#1A1A1A"/><circle cx="-17" cy="-20" r="2.200" fill="#fff"/><circle cx="13" cy="-20" r="2.200" fill="#fff"/><ellipse cx="0" cy="-7" rx="8" ry="5.500" fill="#3B2A20"/><path d="M-14 1Q0 16 14 1" fill="none" stroke="#3B2A20" stroke-width="4" stroke-linecap="round"/><circle cx="-27" cy="-1" r="5" fill="#F5B79A"/><circle cx="27" cy="-1" r="5" fill="#F5B79A"/></g>`,
  rana: `<g><ellipse cx="-44" cy="54" rx="26" ry="21" fill="#3F9A33"/><ellipse cx="44" cy="54" rx="26" ry="21" fill="#3F9A33"/><g fill="#FF8A1F"><circle cx="-66" cy="73" r="7"/><circle cx="-52" cy="77" r="7"/><circle cx="-38" cy="75" r="7"/><circle cx="66" cy="73" r="7"/><circle cx="52" cy="77" r="7"/><circle cx="38" cy="75" r="7"/></g><ellipse cx="0" cy="36" rx="42" ry="43" fill="#5DBB3F"/><ellipse cx="0" cy="44" rx="27" ry="31" fill="#F8F4CF"/><path d="M-40 30l8 6M-41 42l9 4M40 30l-8 6M41 42l-9 4" stroke="#1F6FD1" stroke-width="5" stroke-linecap="round"/><path d="M-32 26Q-62 20-66-2M32 26Q56 40 24 58" fill="none" stroke="#4FAE36" stroke-width="12" stroke-linecap="round"/><g fill="#FF8A1F"><circle cx="-74" cy="-8" r="6"/><circle cx="-66" cy="-14" r="6"/><circle cx="-57" cy="-9" r="6"/><circle cx="18" cy="54" r="6"/><circle cx="16" cy="63" r="6"/></g><ellipse cx="0" cy="-14" rx="54" ry="37" fill="#6CCB48"/><circle cx="-35" cy="-40" r="21" fill="#6CCB48"/><circle cx="35" cy="-40" r="21" fill="#6CCB48"/><circle cx="-35" cy="-41" r="16" fill="#E5322D"/><circle cx="35" cy="-41" r="16" fill="#E5322D"/><ellipse cx="-34" cy="-41" rx="4.500" ry="11" fill="#1A1A1A"/><ellipse cx="34" cy="-41" rx="4.500" ry="11" fill="#1A1A1A"/><circle cx="-40" cy="-47" r="4" fill="#fff"/><circle cx="29" cy="-47" r="4" fill="#fff"/><path d="M-28-6Q0 24 28-6Z" fill="#8C2F2A"/><path d="M-14 4Q0 -2 14 4Q0 14-14 4Z" fill="#FF8E8E"/><circle cx="-40" cy="-6" r="6" fill="#FFB0A0"/><circle cx="40" cy="-6" r="6" fill="#FFB0A0"/></g>`,
  lapa: `<g><path d="M-26 50L-60 92L-46 94L-18 66Z" fill="#1F6FB2"/><path d="M-18 56L-40 96L-26 96L-4 66Z" fill="#C4221D"/><g stroke="#5B5B5B" stroke-width="6" stroke-linecap="round"><path d="M-2 70V80M-10 81H8M18 68V80M10 81H28"/></g><ellipse cx="4" cy="26" rx="38" ry="48" fill="#E5322D"/><circle cx="6" cy="-28" r="35" fill="#E5322D"/><path d="M-32 2Q2 0 4 30H-34Q-38 14-32 2Z" fill="#C4221D"/><path d="M-34 24H4Q4 34 1 42H-32Z" fill="#FFD23F"/><path d="M-33 38H2Q-4 60-20 66Q-32 56-33 38Z" fill="#1F6FB2"/><ellipse cx="18" cy="-28" rx="20" ry="17" fill="#FFF8EE"/><path d="M30-48Q66-46 62-2Q52-14 30-14Z" fill="#FFF0D2"/><path d="M62-2Q66-20 58-34Q56-14 48-11Q56-8 62-2Z" fill="#23343D"/><path d="M30-14Q42-14 46-8Q40 0 28-4Z" fill="#23343D"/><circle cx="15" cy="-32" r="8" fill="#FFE27A"/><circle cx="16" cy="-32" r="5" fill="#10141C"/><circle cx="18" cy="-34" r="1.800" fill="#fff"/></g>`
};
const cmpVolcan = (d) => `<path d="M0 304Q110 272 220 292T440 288V340H0Z" fill="${d.ground}"/><path d="M70 320L175 130Q182 118 195 118H245Q258 118 265 130L370 320Z" fill="${d.cake}"/><path d="M128 215H312L320 229H120Z" fill="${d.fill1}"/><path d="M102 262H338L346 277H94Z" fill="${d.fill2}"/><path d="M160 157L175 130Q182 118 195 118H245Q258 118 265 130L288 172Q288 190 277 187Q267 182 262 170Q255 162 250 174Q249 204 237 204Q225 202 224 178Q217 166 210 178Q208 194 198 191Q188 186 188 172Q180 166 174 178Q168 193 156 187Q149 179 160 157Z" fill="${d.frost}"/><g stroke-width="5" stroke-linecap="round"><path d="M188 142l7 5M238 138l8-3" stroke="#FF5A4E"/><path d="M212 150l3-8M258 156l7 4" stroke="#1F9BD1"/><path d="M174 164l6-5M232 168l7 3" stroke="#F2A900"/></g><path d="M213 78Q213 74 217 74H223Q227 74 227 78V122H213Z" fill="#ffffff"/><path d="M213 90L227 82V92L213 100ZM213 110L227 102V112L213 120Z" fill="${d.candle}"/><path d="M220 74V66" stroke="#23343D" stroke-width="3" stroke-linecap="round"/><path d="M220 26Q242 50 220 70Q198 50 220 26Z" fill="#FF8A1F"/><path d="M220 44Q231 57 220 68Q209 57 220 44Z" fill="#FFE27A"/>`;
const cmpSombrero = (d) => `<g transform="${d.hatPos}"><ellipse cx="0" cy="0" rx="44" ry="10" fill="#E8D9B8"/><path d="M-27-1Q-28-36 0-37Q28-36 27-1Q0 8-27-1Z" fill="#FFF6E0"/><path d="M-27-8Q0 2 27-8V-1Q0 9-27-1Z" fill="${d.ribbon}"/></g>`;
const cmpFlor = (d) => `<g transform="${d.flowerPos}"><g fill="#B44FC0"><ellipse cx="0" cy="-15" rx="9" ry="14"/><ellipse cx="0" cy="-15" rx="9" ry="14" transform="rotate(72)"/><ellipse cx="0" cy="-15" rx="9" ry="14" transform="rotate(144)"/><ellipse cx="0" cy="-15" rx="9" ry="14" transform="rotate(216)"/><ellipse cx="0" cy="-15" rx="9" ry="14" transform="rotate(288)"/></g><circle r="9" fill="#F6D5FA"/><circle r="5" fill="#FFC928"/></g>`;
const CMP_NOMBRES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Setiembre", "Octubre", "Noviembre", "Diciembre"];

// texto(g): g(hombre, mujer, neutro) escoge la redacción según la ficha
const CMP_MESES = {
  1: { evento: "Año nuevo", bg: "#1E2A5A", ground: "#33457F", cake: "#B5651D", fill1: "#FFE9C7", fill2: "#FF9FB0", frost: "#fff", candle: "#E5304F", accent: "#C2263F", animal: "perezoso",
    texto: (g) => `Hay doble motivo para los fuegos artificiales: el año nuevo y ${g("nuestro cumpleañero", "nuestra cumpleañera", "tu cumpleaños")}. Que venga lleno de salud, alegría y aventuras.` },
  2: { evento: "Día del Amor y la Amistad", bg: "#FF9DAC", ground: "#F2708A", cake: "#8C3F2B", fill1: "#FFF1E0", fill2: "#FFC2CC", frost: "#fff", candle: "#E5304F", accent: "#C2264A", animal: "perezoso",
    texto: (g) => `En el mes de la amistad ${g("celebramos a un gran compañero", "celebramos a una gran compañera", "celebramos tu cumpleaños")}. Gracias por tanto cariño en cada jornada.` },
  3: { evento: "Día del Boyero", bg: "#FFCF5C", ground: "#D9822B", cake: "#8A4B2A", fill1: "#FFF1D6", fill2: "#FF8A5C", frost: "#FFF8E6", candle: "#1F6FB2", accent: "#B8431C", animal: "rana",
    texto: (g) => `La carreta viene cargada de abrazos para ${g("nuestro cumpleañero", "nuestra cumpleañera", "celebrar tu cumpleaños")}. Que nunca falten la alegría ni el buen camino.` },
  4: { evento: "Día de la Tierra", bg: "#A6DDF5", ground: "#5DAE4B", cake: "#7A4E2D", fill1: "#D8F0B8", fill2: "#FFE27A", frost: "#F3FFE8", candle: "#2F8F55", accent: "#23754A", animal: "lapa",
    texto: (g) => `El planeta dio otra vuelta al sol y nos tocó celebrarte. Qué suerte tener ${g("un compañero", "una compañera", "en el equipo a alguien")} que deja huella.` },
  5: { evento: "Día del Trabajador", bg: "#63C5B5", ground: "#2E8F79", cake: "#9A5A33", fill1: "#FFE9C7", fill2: "#FF9A7A", frost: "#FFF8E6", candle: "#FF6B4A", accent: "#14705E", animal: "perezoso", hamaca: true,
    texto: (g) => `Hoy la única tarea es celebrar. ¡Un descanso bien merecido ${g("para un trabajador de lujo", "para una trabajadora de lujo", "en tu día")}!` },
  6: { evento: "Día del Árbol", bg: "#CBEBF2", ground: "#7CB954", cake: "#6B4429", fill1: "#E9F5C9", fill2: "#FFC928", frost: "#FFFDF2", candle: "#3FA34D", accent: "#2D7337", animal: "perezoso",
    texto: (g) => `Raíces firmes y siempre creciendo, como un buen árbol. Gracias por darle tanta vida a este equipo${g(", querido compañero", ", querida compañera", "")}.` },
  7: { evento: "Anexión de Guanacaste", bg: "#F47B3A", ground: "#B4481E", cake: "#7A3518", fill1: "#FFF1D6", fill2: "#FF6B4A", frost: "#FFF3DC", candle: "#D62F3A", accent: "#B53A14", animal: "rana",
    texto: (g) => `¡Uyuyuy, bajura! Que suene la marimba, porque hoy la fiesta es ${g("para nuestro cumpleañero", "para nuestra cumpleañera", "por tu cumpleaños")}.` },
  8: { evento: "Día de los Parques Nacionales", bg: "#8ADCE3", ground: "#3F9A5B", cake: "#6B4A30", fill1: "#D8F0B8", fill2: "#8ADCE3", frost: "#ffffff", candle: "#1F9BD1", accent: "#0F6C80", animal: "lapa",
    texto: (g) => `Entre cataratas y senderos, la mejor aventura de hoy es celebrar ${g("a un compañero único", "a una compañera única", "tu cumpleaños")}.` },
  9: { evento: "Día de la Independencia", bg: "#BFE3FA", ground: "#4F9E48", cake: "#8A4B2A", fill1: "#ffffff", fill2: "#D21F33", frost: "#ffffff", candle: "#123C8C", accent: "#123C8C", animal: "perezoso",
    texto: (g) => `Faroles encendidos y banderas arriba: hoy el desfile es en honor a ${g("nuestro cumpleañero", "nuestra cumpleañera", "tu cumpleaños")}.` },
  10: { evento: "Día de la Mascarada Tradicional", bg: "#6A3FA0", ground: "#4B2A78", cake: "#3E2416", fill1: "#FF8A3D", fill2: "#5FE0C5", frost: "#FFB35C", candle: "#6A3FA0", accent: "#6A3FA0", animal: "perezoso",
    texto: (g) => `¡Que salgan los payasos y suene la cimarrona! Hoy bailamos por ${g("el cumpleañero más alegre del equipo", "la cumpleañera más alegre del equipo", "tu cumpleaños")}.` },
  11: { evento: "Temporada de café", bg: "#F3D3A4", ground: "#A8683A", cake: "#5B3220", fill1: "#F3D9B5", fill2: "#E0322B", frost: "#FFF6E6", candle: "#E0322B", accent: "#9C2F20", animal: "rana",
    texto: (g) => `Un cafecito recién chorreado y un abrazo enorme para ${g("un compañero", "una compañera", "alguien")} que le pone sabor a cada día.` },
  12: { evento: "Navidad", bg: "#14735D", ground: "#0D5242", cake: "#7A3E22", fill1: "#FFE9C7", fill2: "#E0322B", frost: "#ffffff", candle: "#E0322B", accent: "#B3231D", animal: "perezoso",
    texto: (g) => `Luces, tamales y queque: el mes viene completo. Gracias por otro año de equipo${g(", querido compañero", ", querida compañera", "")}.` }
};
// Si no entró al sistema el día de su cumpleaños
const CMP_TARDE = (g) => `No te vimos el día de tu cumpleaños, pero la celebración sigue en pie. ¡Esperamos que la hayas pasado lindísimo${g(", querido compañero", ", querida compañera", "")}!`;

const CMP_POS = { perezoso: "translate(92 242)", rana: "translate(92 244)", lapa: "translate(86 236)" };
const CMP_SOMBRERO = { rana: "translate(0 -59) scale(.8)", perezoso: "translate(0 -52)", lapa: "translate(2 -54) rotate(-6) scale(.92)" };
const CMP_FLOR = { rana: "translate(0 -54) scale(.9)", perezoso: "translate(32 -52)", lapa: "translate(-14 -56)" };

const CMP_CSS = `
.cmp-fondo{position:fixed;inset:0;z-index:5000;overflow:auto;display:flex;padding:16px;background:rgba(28,43,48,.66);box-sizing:border-box;animation:cmpFondo .25s ease-out}
.cmp-fondo *{box-sizing:border-box}
.cmp-caja{position:relative;margin:auto;width:100%;max-width:420px;flex:none;background:#fff;border-radius:24px;overflow:hidden;box-shadow:0 30px 70px -20px rgba(0,0,0,.6);font-family:"Baloo 2","Trebuchet MS",sans-serif;color:#23343D;text-align:center;animation:cmpEntra .45s cubic-bezier(.2,1.2,.4,1)}
.cmp-caja:focus{outline:none}
.cmp-cerrar{position:absolute;top:12px;right:12px;z-index:2;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.35);display:grid;place-items:center;cursor:pointer}
.cmp-cerrar:hover{background:#E8EEF0}
.cmp-cerrar:focus-visible{outline:3px solid #23343D;outline-offset:2px}
.cmp-escena{position:relative;aspect-ratio:440/340;overflow:hidden}
.cmp-escena svg{position:absolute;inset:0;width:100%;height:100%;max-width:none;display:block}
.cmp-escena svg.cmp-onda{inset:auto 0 -3px 0;height:7%}
.cmp-texto{padding:6px 26px 24px;display:flex;flex-direction:column;align-items:center}
.cmp-evento{font-size:15px;font-weight:600;line-height:1.3}
.cmp-titulo{margin:6px 0 0;font:600 25px/1.05 "Baloo 2","Trebuchet MS",sans-serif;color:#23343D;letter-spacing:normal}
.cmp-titulo b{display:block;max-width:100%;font-size:50px;line-height:1.02;font-weight:800;overflow-wrap:anywhere}
.cmp-titulo b.cmp-largo{font-size:38px;line-height:1.1}
.cmp-mensaje{margin:8px 0 0;font-size:17px;line-height:1.38;font-weight:500;text-wrap:pretty}
.cmp-de{margin-top:12px;font-size:15px;line-height:1.35;font-weight:500;color:#4A5A62}
.cmp-firma{margin-top:2px;font-family:Kalam,"Segoe Print",cursive;font-weight:700;font-size:23px;line-height:1.15}
.cmp-boton{margin-top:16px;min-height:46px;padding:6px 34px;border:0;border-radius:23px;color:#fff;font:600 18px/1.3 "Baloo 2","Trebuchet MS",sans-serif;cursor:pointer}
.cmp-boton:hover{filter:brightness(1.1)}
.cmp-boton:focus-visible{outline:3px solid #23343D;outline-offset:3px}
@keyframes cmpFondo{from{opacity:0}}
@keyframes cmpEntra{from{opacity:0;transform:translateY(24px) scale(.92)}}
@media (prefers-reduced-motion:reduce){.cmp-fondo,.cmp-caja{animation:none}}
@media print{.cmp-fondo{display:none}}`;

const limpio = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const capa = (dibujo) => `<svg viewBox="0 0 440 340" aria-hidden="true">${dibujo}</svg>`;

function preparar() {
  if (document.getElementById("cmpEstilos")) return;
  const letra = document.createElement("link");
  letra.rel = "stylesheet";
  letra.href = "https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;600;800&family=Kalam:wght@700&display=swap";
  const estilo = document.createElement("style");
  estilo.id = "cmpEstilos";
  estilo.textContent = CMP_CSS;
  document.head.append(letra, estilo);
}

function html({ nombre, genero, mes, tarde }) {
  const m = CMP_MESES[mes] || CMP_MESES[1];
  const g = (h, f, n) => (genero === "hombre" ? h : genero === "mujer" ? f : n);
  const d = { ...m, ribbon: m.accent, hatPos: CMP_SOMBRERO[m.animal], flowerPos: CMP_FLOR[m.animal] };
  const anfitrion = `<g transform="${m.hamaca ? "translate(220 238)" : CMP_POS[m.animal]}">${CMP_ANIMAL[m.animal]}${g(cmpSombrero(d), cmpFlor(d), "")}</g>`;
  // La hamaca de mayo va delante del animal; en los demás meses el primer plano va detrás
  const orden = m.hamaca ? [anfitrion, CMP_FRENTE[mes]] : [CMP_FRENTE[mes], anfitrion];
  return `
    <div class="cmp-caja" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="cmpTitulo" aria-describedby="cmpMensaje">
      <button type="button" class="cmp-cerrar" aria-label="Cerrar"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 5L19 19M19 5L5 19" stroke="#23343D" stroke-width="3" stroke-linecap="round"/></svg></button>
      <div class="cmp-escena" style="background:${m.bg}">
        ${capa(CMP_FONDO[mes])}${capa(cmpVolcan(d))}${orden.map(capa).join("")}
        <svg class="cmp-onda" viewBox="0 0 440 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 22Q55 0 110 20T220 20T330 20T440 18V40H0Z" fill="#fff"/></svg>
      </div>
      <div class="cmp-texto">
        <div class="cmp-evento" style="color:${m.accent}">${CMP_NOMBRES[mes - 1]} · ${m.evento}</div>
        <h2 class="cmp-titulo" id="cmpTitulo">¡Feliz cumpleaños, <b class="${String(nombre).length > 11 ? "cmp-largo" : ""}" style="color:${m.accent}">${limpio(nombre)}!</b></h2>
        <p class="cmp-mensaje" id="cmpMensaje">${tarde ? CMP_TARDE(g) : m.texto(g)}</p>
        <div class="cmp-de">De parte de todos tus compañeros de</div>
        <div class="cmp-firma">Home Vacations<br>&amp; The House of Tours</div>
        <button type="button" class="cmp-boton" style="background:${m.accent}">¡Muchas gracias!</button>
      </div>
    </div>`;
}

let quitar = null;   // cierra la tarjeta abierta sin anotarla

function mostrar(datos, alCerrar) {
  if (quitar) quitar();
  preparar();
  const antes = document.activeElement;
  const fondo = document.createElement("div");
  fondo.className = "cmp-fondo";
  fondo.innerHTML = html(datos);
  document.body.append(fondo);
  const caja = fondo.firstElementChild, boton = fondo.querySelector(".cmp-boton"), equis = fondo.querySelector(".cmp-cerrar");

  // En pantallas bajas se reduce un poco para que el botón quede a la vista
  const ajustar = () => {
    caja.style.zoom = "";
    const libre = fondo.clientHeight - 32, alto = caja.offsetHeight;
    if (alto > libre) caja.style.zoom = Math.max(0.72, libre / alto).toFixed(3);
  };
  const teclas = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); }
    else if (e.key === "Tab") { e.preventDefault(); (document.activeElement === boton ? equis : boton).focus(); }
  };
  const sacar = () => {
    document.removeEventListener("keydown", teclas, true);
    window.removeEventListener("resize", ajustar);
    fondo.remove();
    quitar = null;
    if (antes?.isConnected) antes.focus?.();
  };
  const cerrar = () => { sacar(); alCerrar?.(); };
  quitar = sacar;
  boton.addEventListener("click", cerrar);
  equis.addEventListener("click", cerrar);
  document.addEventListener("keydown", teclas, true);
  window.addEventListener("resize", ajustar);
  ajustar();
  document.fonts?.ready.then(() => { if (fondo.isConnected) ajustar(); });
  caja.focus({ preventScroll: true });
}

/* ---------- Revisión: al entrar y luego cada cuarto de hora en punto ----------
   La base de datos entrega la tarjeta desde las 9:00 a. m. de Costa Rica; si el sistema
   ya estaba abierto, aparece sola al dar las 9. */
let bd = null, modulo = null, turnoRevisado = null, revisando = false, sesion = 0;
const turnoActual = () => Math.floor(Date.now() / (15 * 60000));
const recordada = (k) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
const recordar = (k) => { try { localStorage.setItem(k, "1"); } catch { /* sin almacenamiento */ } };

async function anotarVista() {
  for (let i = 0; i < 3; i++) {
    try { const { error } = await bd.rpc("tarjeta_cumple_vista", { p_modulo: modulo }); if (!error) return; } catch { /* reintenta */ }
    await new Promise((r) => setTimeout(r, 4000));
  }
}

async function revisar(cliente, cual) {
  if (cliente) { bd = cliente; modulo = cual; }
  const turno = turnoActual();
  if (!bd || revisando || quitar || turnoRevisado === turno) return;
  revisando = true;
  const mia = sesion;
  try {
    const { data, error } = await bd.rpc("mi_tarjeta_cumple");
    if (error || mia !== sesion) return;      // sin conexión: se intenta de nuevo más tarde
    turnoRevisado = turno;
    if (!data) return;
    const clave = `cumple-${data.cumple}-${data.nombre}`;
    if (recordada(clave)) { anotarVista(); return; }
    mostrar(data, () => { recordar(clave); anotarVista(); });
  } catch { /* la tarjeta nunca debe afectar al resto del sistema */ }
  finally { revisando = false; }
}

function salir() { sesion++; bd = null; turnoRevisado = null; if (quitar) quitar(); }

setInterval(() => { if (!document.hidden) revisar(); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });

return { revisar, salir, mostrar };
})();

/* ---------- Arranque en el panel de THOT (en Ama de llaves lo llama limpieza/index.html) ---------- */
if (document.getElementById("vistaApp") && typeof db !== "undefined") {
  const alEntrar = () => {
    if (!app.yo || document.getElementById("vistaApp").hidden) return;
    // Quien trabaja solo en Ama de llaves pasa de inmediato a ese módulo: la ve allá
    if (app.soloHorario && CONFIG.moduloAmaLlaves && location.hash !== "#horarios") return;
    Cumple.revisar(db, "thot");
  };
  new MutationObserver(alEntrar).observe(document.getElementById("vistaApp"), { attributes: true, attributeFilter: ["hidden"] });
  alEntrar();
  db.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") Cumple.salir(); });
}
