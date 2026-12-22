import { MISSIONS } from './sim/maps';
import { parade, stage } from './dev';
import { Bot } from './sim/bot';
import './ui/style.css';
import { Game } from './game';
const fail = (m: string) => { document.body.innerHTML = `<div style="position:fixed;inset:0;display:grid;place-content:center;text-align:center;gap:12px;color:#f3ede2;font:16px system-ui;padding:30px"><h1 style="font-size:32px">HIVEBREAK cannot start</h1><p>${m}</p><p><a style="color:#ff8a2b" href="/legacy/">Play the legacy version instead</a></p></div>`; };
try { const g = new Game(); if (import.meta.env.DEV) Object.assign(window, { game: g, MISSIONS, Bot, stage: (...a: [number, number?, number?, (0 | 1 | 2)?]) => stage(g, ...a), parade: (...a: [never, number?, number?, number?, number?, number?]) => parade(g, ...a) }); g.boot().catch(e => { console.error(e); fail('Something went wrong while loading. Try reloading the page.'); }); } catch (e) { console.error(e); fail('This game needs WebGL 2. Try a recent version of Chrome, Edge, Firefox or Safari with hardware acceleration turned on.'); }
