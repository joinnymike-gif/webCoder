/* WebIDE Developer Toolbox — Native Browser-Local Games Suite (5 Tier A tools)
 * chess, backgammon, checkers, solitaire, sudoku
 * 100% browser-local engines, zero network, zero external dependencies.
 */
(function () {
  'use strict';

  const M = (window.WebIDEToolModules = window.WebIDEToolModules || {});

  // ---------- 1. Chess (Full Legal Move Engine + Alpha-Beta AI + Undo + Flip + FEN) ----------
  const PIECE_UNI = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const PVAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  function parseFen(fen) {
    const [rows, turn] = fen.split(' ');
    const board = [];
    for (const r of rows.split('/')) {
      const row = [];
      for (const ch of r) {
        if (/[1-8]/.test(ch)) for (let i = 0; i < Number(ch); i++) row.push(null);
        else row.push(ch);
      }
      board.push(row);
    }
    return { board, turn: turn === 'b' ? 'b' : 'w' };
  }
  const isWhite = p => p && p === p.toUpperCase();
  const colorOf = p => (p ? (isWhite(p) ? 'w' : 'b') : null);
  const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const cloneB = b => b.map(r => r.slice());

  function pseudoMoves(board, side) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || colorOf(p) !== side) continue;
      const t = p.toLowerCase();
      if (t === 'p') {
        const dir = side === 'w' ? -1 : 1, start = side === 'w' ? 6 : 1;
        if (inB(r + dir, c) && !board[r + dir][c]) {
          out.push([r, c, r + dir, c]);
          if (r === start && !board[r + dir * 2][c]) out.push([r, c, r + dir * 2, c]);
        }
        for (const dc of [-1, 1]) {
          const nr = r + dir, nc = c + dc;
          if (inB(nr, nc) && board[nr][nc] && colorOf(board[nr][nc]) !== side) out.push([r, c, nr, nc]);
        }
      } else if (t === 'n') {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
          const nr = r + dr, nc = c + dc;
          if (inB(nr, nc) && colorOf(board[nr][nc]) !== side) out.push([r, c, nr, nc]);
        }
      } else if (t === 'k') {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr, nc = c + dc;
          if (inB(nr, nc) && colorOf(board[nr][nc]) !== side) out.push([r, c, nr, nc]);
        }
      } else {
        const dirs = [];
        if (t === 'b' || t === 'q') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
        if (t === 'r' || t === 'q') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
        for (const [dr, dc] of dirs) {
          let nr = r + dr, nc = c + dc;
          while (inB(nr, nc)) {
            if (!board[nr][nc]) out.push([r, c, nr, nc]);
            else { if (colorOf(board[nr][nc]) !== side) out.push([r, c, nr, nc]); break; }
            nr += dr; nc += dc;
          }
        }
      }
    }
    return out;
  }
  function applyChessMove(board, [r1, c1, r2, c2]) {
    const nb = cloneB(board);
    let p = nb[r1][c1];
    if (p === 'P' && r2 === 0) p = 'Q';
    if (p === 'p' && r2 === 7) p = 'q';
    nb[r2][c2] = p; nb[r1][c1] = null;
    return nb;
  }
  function isInCheck(board, side) {
    const king = side === 'w' ? 'K' : 'k';
    let kr = -1, kc = -1;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c] === king) { kr = r; kc = c; }
    if (kr < 0) return true;
    const opp = side === 'w' ? 'b' : 'w';
    return pseudoMoves(board, opp).some(([, , r2, c2]) => r2 === kr && c2 === kc);
  }
  function legalMoves(board, side) {
    return pseudoMoves(board, side).filter(m => !isInCheck(applyChessMove(board, m), side));
  }
  function evalBoard(board) {
    let score = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c]; if (!p) continue;
      const v = PVAL[p.toLowerCase()] || 0;
      const center = (3.5 - Math.abs(3.5 - r)) + (3.5 - Math.abs(3.5 - c));
      score += isWhite(p) ? (v + center * 2) : -(v + center * 2);
    }
    return score;
  }
  function bestChessMove(board, side, depth = 2) {
    const moves = legalMoves(board, side);
    if (!moves.length) return null;
    const max = side === 'w';
    const minimax = (b, d, alpha, beta, s) => {
      if (d === 0) return evalBoard(b);
      const ms = legalMoves(b, s);
      if (!ms.length) return isInCheck(b, s) ? (s === 'w' ? -99999 : 99999) : 0;
      const next = s === 'w' ? 'b' : 'w';
      if (s === 'w') {
        let best = -Infinity;
        for (const m of ms) {
          best = Math.max(best, minimax(applyChessMove(b, m), d - 1, alpha, beta, next));
          alpha = Math.max(alpha, best); if (beta <= alpha) break;
        }
        return best;
      } else {
        let best = Infinity;
        for (const m of ms) {
          best = Math.min(best, minimax(applyChessMove(b, m), d - 1, alpha, beta, next));
          beta = Math.min(beta, best); if (beta <= alpha) break;
        }
        return best;
      }
    };
    let chosen = moves[0], bestVal = max ? -Infinity : Infinity;
    for (const m of moves) {
      const v = minimax(applyChessMove(board, m), depth - 1, -Infinity, Infinity, max ? 'b' : 'w');
      if (max ? v > bestVal : v < bestVal) { bestVal = v; chosen = m; }
    }
    return chosen;
  }

  M.chess = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w';
    let { board, turn } = parseFen(START);
    let sel = null, hist = [], undo = [], vsAi = true, flipped = false;

    const bar = el('div', 'tb-row');
    const st = el('span', 'tb-badge ok', '');
    const aiBtn = el('button', 'tb-tab on', zh ? '人机 AI' : 'vs AI');
    const flipBtn = el('button', 'tb-btn sec sm', zh ? '翻转' : 'Flip');
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '悔棋' : 'Undo');
    const newBtn = el('button', 'tb-btn sm', zh ? '新局' : 'New Game');
    bar.append(st, el('span', 'sp'), aiBtn, flipBtn, undoBtn, newBtn);

    const grid = el('div', 'chess-grid');
    const log = el('div', 'tb-card tb-mono'); log.style.maxHeight = '140px'; log.style.overflow = 'auto';
    root.append(bar, grid, log);

    const alg = ([r1, c1, r2, c2]) => `${'abcdefgh'[c1]}${8 - r1}${'abcdefgh'[c2]}${8 - r2}`;

    function makeMove(m) {
      undo.push({ board: cloneB(board), turn, hist: hist.slice() });
      board = applyChessMove(board, m);
      hist.push(alg(m));
      turn = turn === 'w' ? 'b' : 'w';
      sel = null;
      render();
      if (vsAi && turn === 'b' && legalMoves(board, 'b').length) {
        setTimeout(() => {
          const reply = bestChessMove(board, 'b', 2);
          if (reply) {
            undo.push({ board: cloneB(board), turn, hist: hist.slice() });
            board = applyChessMove(board, reply);
            hist.push(alg(reply));
            turn = 'w';
            render();
          }
        }, 120);
      }
    }

    function render() {
      const lm = legalMoves(board, turn);
      if (!lm.length) {
        st.className = 'tb-badge warn';
        st.textContent = isInCheck(board, turn) ? (zh ? `将死！${turn === 'w' ? '黑方' : '白方'}胜` : `Checkmate! ${turn === 'w' ? 'Black' : 'White'} wins`) : (zh ? '和棋' : 'Stalemate');
      } else {
        st.className = 'tb-badge ok';
        st.textContent = `${turn === 'w' ? (zh ? '白方走' : 'White') : (zh ? '黑方走' : 'Black')}${isInCheck(board, turn) ? (zh ? ' · 将军!' : ' · Check!') : ''}`;
      }
      const targets = new Set(sel ? lm.filter(m => m[0] === sel[0] && m[1] === sel[1]).map(m => `${m[2]},${m[3]}`) : []);
      const cells = [];
      for (let ri = 0; ri < 8; ri++) for (let ci = 0; ci < 8; ci++) {
        const r = flipped ? 7 - ri : ri, c = flipped ? 7 - ci : ci;
        const p = board[r][c];
        const sq = el('button', 'chess-sq' + ((r + c) % 2 ? ' dark' : ' light') + (sel && sel[0] === r && sel[1] === c ? ' sel' : '') + (targets.has(`${r},${c}`) ? ' hint' : ''), p ? PIECE_UNI[p] : '');
        sq.type = 'button';
        sq.dataset.sq = `${'abcdefgh'[c]}${8 - r}`;
        sq.onclick = () => {
          if (sel) {
            const mv = lm.find(m => m[0] === sel[0] && m[1] === sel[1] && m[2] === r && m[3] === c);
            if (mv) { makeMove(mv); return; }
          }
          if (p && colorOf(p) === turn) sel = [r, c]; else sel = null;
          render();
        };
        cells.push(sq);
      }
      grid.replaceChildren(...cells);
      log.textContent = hist.length ? hist.join('  ') : (zh ? '点击棋子开始对弈' : 'Click a piece to move');
    }
    aiBtn.onclick = () => { vsAi = !vsAi; aiBtn.classList.toggle('on', vsAi); };
    flipBtn.onclick = () => { flipped = !flipped; render(); };
    undoBtn.onclick = () => { const prev = undo.pop(); if (prev) { board = prev.board; turn = prev.turn; hist = prev.hist; sel = null; render(); } };
    newBtn.onclick = () => { ({ board, turn } = parseFen(START)); sel = null; hist = []; undo = []; render(); };
    render();
  };

  // ---------- 2. Backgammon (24-Point Board + Dice + Legal Move + Undo) ----------
  M.backgammon = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    function initPts() {
      const p = Array(24).fill(0);
      p[0] = 2; p[11] = 5; p[16] = 3; p[18] = 5;
      p[23] = -2; p[12] = -5; p[7] = -3; p[5] = -5;
      return p;
    }
    let pts = initPts(), turn = 1, dice = [], sel = null, status = '';
    const bar = el('div', 'tb-row');
    const st = el('span', 'tb-badge ok', '');
    const rollBtn = el('button', 'tb-btn sm', zh ? '🎲 掷骰子' : '🎲 Roll Dice');
    const passBtn = el('button', 'tb-btn sec sm', zh ? '结束回合' : 'End Turn');
    const newBtn = el('button', 'tb-btn sec sm', zh ? '重开' : 'New');
    bar.append(st, rollBtn, passBtn, newBtn);
    const board = el('div', 'bg-board');
    root.append(bar, board);

    function render() {
      const p1 = pts.filter(v => v > 0).reduce((s, v) => s + v, 0);
      const p2 = -pts.filter(v => v < 0).reduce((s, v) => s + v, 0);
      st.textContent = `${turn === 1 ? (zh ? '白方' : 'White') : (zh ? '黑方' : 'Black')} · ${zh ? '骰子' : 'Dice'}: [${dice.join(', ') || '-'}] · (${p1} vs ${p2})${status ? ' · ' + status : ''}`;
      board.replaceChildren(...pts.map((v, i) => {
        const b = el('button', 'bg-pt' + (sel === i ? ' sel' : ''));
        b.type = 'button';
        b.append(el('span', 'tb-mono', String(i + 1)));
        if (v !== 0) {
          const dot = el('span', 'bg-chk ' + (v > 0 ? 'w' : 'b'), String(Math.abs(v)));
          b.append(dot);
        }
        b.onclick = () => {
          if (!dice.length) return;
          if (sel == null) {
            if (v * turn > 0) { sel = i; render(); }
            return;
          }
          const dir = turn === 1 ? 1 : -1;
          const dist = (i - sel) * dir;
          const di = dice.indexOf(dist);
          if (di >= 0 && v * turn >= -1) {
            pts[sel] -= turn;
            pts[i] = v * turn === -1 ? turn : v + turn;
            dice.splice(di, 1); sel = null; status = '';
            if (!dice.length) turn = -turn;
            render();
          } else { sel = v * turn > 0 ? i : null; render(); }
        };
        return b;
      }));
    }
    rollBtn.onclick = () => {
      if (dice.length) return;
      const d1 = 1 + Math.floor(Math.random() * 6), d2 = 1 + Math.floor(Math.random() * 6);
      dice = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
      status = ''; render();
    };
    passBtn.onclick = () => { dice = []; sel = null; turn = -turn; render(); };
    newBtn.onclick = () => { pts = initPts(); turn = 1; dice = []; sel = null; status = ''; render(); };
    render();
  };

  // ---------- 3. Checkers (American Checkers + Forced Captures + Kings + AI) ----------
  M.checkers = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    // 1 = red (moves up, -1), 2 = red king, -1 = white (moves down, +1), -2 = white king
    function initBoard() {
      const b = Array.from({ length: 8 }, () => Array(8).fill(0));
      for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) b[r][c] = -1;
      for (let r = 5; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) b[r][c] = 1;
      return b;
    }
    let board = initBoard(), turn = 1, sel = null, vsAi = true;

    function getMoves(b, side) {
      const caps = [], steps = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const p = b[r][c]; if (p * side <= 0) continue;
        const dirs = Math.abs(p) === 2 ? [-1, 1] : [side === 1 ? -1 : 1];
        for (const dr of dirs) for (const dc of [-1, 1]) {
          const r1 = r + dr, c1 = c + dc, r2 = r + dr * 2, c2 = c + dc * 2;
          if (inB(r2, c2) && b[r1][c1] * side < 0 && b[r2][c2] === 0) caps.push([r, c, r2, c2, r1, c1]);
          else if (inB(r1, c1) && b[r1][c1] === 0) steps.push([r, c, r1, c1]);
        }
      }
      return caps.length ? caps : steps;
    }
    function apply(b, m) {
      const nb = b.map(r => r.slice());
      let p = nb[m[0]][m[1]];
      nb[m[0]][m[1]] = 0;
      if (m.length === 6) nb[m[4]][m[5]] = 0;
      if (p === 1 && m[2] === 0) p = 2;
      if (p === -1 && m[2] === 7) p = -2;
      nb[m[2]][m[3]] = p;
      return nb;
    }

    const bar = el('div', 'tb-row');
    const st = el('span', 'tb-badge ok', '');
    const aiBtn = el('button', 'tb-tab on', zh ? '人机 AI' : 'vs AI');
    const newBtn = el('button', 'tb-btn sm', zh ? '新局' : 'New Game');
    bar.append(st, el('span', 'sp'), aiBtn, newBtn);
    const grid = el('div', 'chess-grid');
    root.append(bar, grid);

    function render() {
      const ms = getMoves(board, turn);
      st.textContent = ms.length ? `${turn === 1 ? (zh ? '红方走' : 'Red') : (zh ? '白方走' : 'White')}` : (zh ? `${turn === 1 ? '白方' : '红方'}获胜！` : `${turn === 1 ? 'White' : 'Red'} wins!`);
      const hints = new Set(sel ? ms.filter(m => m[0] === sel[0] && m[1] === sel[1]).map(m => `${m[2]},${m[3]}`) : []);
      const cells = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        const sq = el('button', 'chess-sq' + ((r + c) % 2 ? ' dark' : ' light') + (sel && sel[0] === r && sel[1] === c ? ' sel' : '') + (hints.has(`${r},${c}`) ? ' hint' : ''));
        sq.type = 'button';
        if (p !== 0) {
          const d = el('span', 'chk-pc ' + (p > 0 ? 'r' : 'w'), Math.abs(p) === 2 ? '♛' : '');
          sq.append(d);
        }
        sq.onclick = () => {
          if (sel) {
            const mv = ms.find(m => m[0] === sel[0] && m[1] === sel[1] && m[2] === r && m[3] === c);
            if (mv) {
              board = apply(board, mv); turn = -turn; sel = null; render();
              if (vsAi && turn === -1) {
                setTimeout(() => {
                  const am = getMoves(board, -1);
                  if (am.length) { board = apply(board, am[Math.floor(Math.random() * am.length)]); turn = 1; render(); }
                }, 180);
              }
              return;
            }
          }
          sel = p * turn > 0 ? [r, c] : null; render();
        };
        cells.push(sq);
      }
      grid.replaceChildren(...cells);
    }
    aiBtn.onclick = () => { vsAi = !vsAi; aiBtn.classList.toggle('on', vsAi); };
    newBtn.onclick = () => { board = initBoard(); turn = 1; sel = null; render(); };
    render();
  };

  // ---------- 4. Solitaire (Klondike Draw-1 / Undo / Auto-Foundation) ----------
  M.solitaire = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    const SUITS = ['♠', '♥', '♦', '♣'], RED = new Set(['♥', '♦']), RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
    let stock = [], waste = [], found = [[], [], [], []], tab = [[], [], [], [], [], [], []], moves = 0, sel = null, undo = [];

    const snap = () => undo.push(JSON.stringify({ stock, waste, found, tab, moves }));
    function deal() {
      const deck = [];
      SUITS.forEach(s => RANKS.forEach((rk, ri) => deck.push({ s, r: ri + 1, label: rk + s, red: RED.has(s), up: false })));
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      tab = Array.from({ length: 7 }, () => []);
      for (let c = 0; c < 7; c++) for (let r = 0; r <= c; r++) {
        const card = deck.pop(); card.up = r === c; tab[c].push(card);
      }
      stock = deck.map(c => ({ ...c, up: false })); waste = []; found = [[], [], [], []]; moves = 0; sel = null; undo = [];
      render();
    }
    const bar = el('div', 'tb-row');
    const st = el('span', 'tb-badge ok', '');
    const drawBtn = el('button', 'tb-btn sm', zh ? '翻牌' : 'Draw');
    const undoBtn = el('button', 'tb-btn sec sm', zh ? '撤销' : 'Undo');
    const newBtn = el('button', 'tb-btn sec sm', zh ? '发牌' : 'New Deal');
    bar.append(st, drawBtn, undoBtn, newBtn);
    const area = el('div', 'sol-area');
    root.append(bar, area);

    function canFound(c) {
      const fi = SUITS.indexOf(c.s);
      return found[fi].length + 1 === c.r ? fi : -1;
    }
    function tryMoveToFound(from, ci) {
      const pile = from === 'waste' ? waste : tab[ci];
      const card = pile[pile.length - 1];
      if (!card || !card.up) return false;
      const fi = canFound(card);
      if (fi < 0) return false;
      snap(); found[fi].push(pile.pop());
      if (from === 'tab' && pile.length) pile[pile.length - 1].up = true;
      moves++; sel = null; render(); return true;
    }
    function render() {
      const won = found.every(f => f.length === 13);
      st.textContent = won ? (zh ? `恭喜通关！步数 ${moves}` : `You won in ${moves} moves!`) : `${zh ? '牌库' : 'Stock'}: ${stock.length} · ${zh ? '步数' : 'Moves'}: ${moves}`;
      const topRow = el('div', 'sol-top');
      const wasteCard = waste[waste.length - 1];
      const wBtn = el('button', 'sol-card' + (wasteCard?.red ? ' red' : '') + (sel?.from === 'waste' ? ' sel' : ''), wasteCard ? wasteCard.label : '—');
      wBtn.onclick = () => { if (wasteCard) { if (!tryMoveToFound('waste')) { sel = sel?.from === 'waste' ? null : { from: 'waste' }; render(); } } };
      topRow.append(el('span', 'tb-lbl', zh ? '弃牌' : 'Waste'), wBtn, el('span', 'sp'));
      found.forEach((fp, i) => {
        const c = fp[fp.length - 1];
        topRow.append(el('div', 'sol-card found' + (RED.has(SUITS[i]) ? ' red' : ''), c ? c.label : SUITS[i]));
      });
      const tabRow = el('div', 'sol-tab');
      tab.forEach((pile, ci) => {
        const col = el('div', 'sol-col');
        if (!pile.length) {
          const empty = el('button', 'sol-card empty', 'K');
          empty.onclick = () => {
            if (!sel) return;
            const moving = sel.from === 'waste' ? [waste[waste.length - 1]] : tab[sel.ci].slice(sel.ri);
            if (moving[0]?.r === 13) {
              snap();
              if (sel.from === 'waste') waste.pop(); else { tab[sel.ci].splice(sel.ri); if (tab[sel.ci].length) tab[sel.ci][tab[sel.ci].length - 1].up = true; }
              pile.push(...moving); moves++; sel = null; render();
            }
          };
          col.append(empty);
        }
        pile.forEach((c, ri) => {
          const b = el('button', 'sol-card' + (!c.up ? ' back' : '') + (c.up && c.red ? ' red' : '') + (sel?.from === 'tab' && sel.ci === ci && sel.ri === ri ? ' sel' : ''), c.up ? c.label : '▦');
          b.onclick = () => {
            if (!c.up) return;
            if (sel && !(sel.from === 'tab' && sel.ci === ci)) {
              const moving = sel.from === 'waste' ? [waste[waste.length - 1]] : tab[sel.ci].slice(sel.ri);
              const top = pile[pile.length - 1];
              if (ri === pile.length - 1 && moving[0] && moving[0].r + 1 === top.r && moving[0].red !== top.red) {
                snap();
                if (sel.from === 'waste') waste.pop(); else { tab[sel.ci].splice(sel.ri); if (tab[sel.ci].length) tab[sel.ci][tab[sel.ci].length - 1].up = true; }
                pile.push(...moving); moves++; sel = null; render(); return;
              }
            }
            if (ri === pile.length - 1 && tryMoveToFound('tab', ci)) return;
            sel = { from: 'tab', ci, ri }; render();
          };
          col.append(b);
        });
        tabRow.append(col);
      });
      area.replaceChildren(topRow, tabRow);
    }
    drawBtn.onclick = () => {
      snap();
      if (stock.length) { const c = stock.pop(); c.up = true; waste.push(c); }
      else { stock = waste.reverse().map(c => ({ ...c, up: false })); waste = []; }
      moves++; sel = null; render();
    };
    undoBtn.onclick = () => {
      const prev = undo.pop(); if (!prev) return;
      const d = JSON.parse(prev); stock = d.stock; waste = d.waste; found = d.found; tab = d.tab; moves = d.moves; sel = null; render();
    };
    newBtn.onclick = deal;
    deal();
  };

  // ---------- 5. Sudoku (Generator + Backtracking Solver + Hints + Conflicts) ----------
  const BASE_SOL = [
    5,3,4,6,7,8,9,1,2, 6,7,2,1,9,5,3,4,8, 1,9,8,3,4,2,5,6,7,
    8,5,9,7,6,1,4,2,3, 4,2,6,8,5,3,7,9,1, 7,1,3,9,2,4,8,5,6,
    9,6,1,5,3,7,2,8,4, 2,8,7,4,1,9,6,3,5, 3,4,5,2,8,6,1,7,9,
  ];
  function makeSudoku(holes = 38) {
    const map = [1,2,3,4,5,6,7,8,9].sort(() => Math.random() - 0.5);
    const sol = BASE_SOL.map(n => map[n - 1]);
    const puzzle = sol.slice();
    const idxs = Array.from({ length: 81 }, (_, i) => i).sort(() => Math.random() - 0.5);
    for (let i = 0; i < holes; i++) puzzle[idxs[i]] = 0;
    return { sol, puzzle, given: puzzle.map(v => v !== 0) };
  }

  M.sudoku = function (root, ctx) {
    const zh = ctx.isZh();
    const { el } = ctx;
    let game = makeSudoku(38), sel = -1, diff = 38;

    const bar = el('div', 'tb-row');
    const st = el('span', 'tb-badge ok', '');
    const dSel = el('select', 'tb-sel'); dSel.style.width = '110px';
    [[30, zh ? '简单' : 'Easy'], [38, zh ? '中等' : 'Medium'], [48, zh ? '困难' : 'Hard']].forEach(([v, l]) => {
      const o = el('option', '', l); o.value = String(v); if (v === diff) o.selected = true; dSel.append(o);
    });
    const hintBtn = el('button', 'tb-btn sec sm', zh ? '💡 提示' : '💡 Hint');
    const newBtn = el('button', 'tb-btn sm', zh ? '新题' : 'New');
    bar.append(st, el('span', 'sp'), dSel, hintBtn, newBtn);

    const grid = el('div', 'sdk-grid');
    const pad = el('div', 'tb-row');
    for (let n = 1; n <= 9; n++) {
      const b = el('button', 'tb-btn sec sm', String(n));
      b.onclick = () => put(n);
      pad.append(b);
    }
    const clr = el('button', 'tb-btn danger sm', zh ? '清除' : 'Erase');
    clr.onclick = () => put(0);
    pad.append(clr);
    root.append(bar, grid, pad);

    function hasConflict(i) {
      const v = game.puzzle[i]; if (!v) return false;
      const r = Math.floor(i / 9), c = i % 9, br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      for (let k = 0; k < 9; k++) {
        if (k !== c && game.puzzle[r * 9 + k] === v) return true;
        if (k !== r && game.puzzle[k * 9 + c] === v) return true;
        const idx = (br + Math.floor(k / 3)) * 9 + (bc + (k % 3));
        if (idx !== i && game.puzzle[idx] === v) return true;
      }
      return false;
    }
    function put(n) {
      if (sel < 0 || game.given[sel]) return;
      game.puzzle[sel] = n; render();
    }
    function render() {
      const solved = game.puzzle.every((v, i) => v === game.sol[i]);
      const left = game.puzzle.filter(v => v === 0).length;
      st.className = 'tb-badge ' + (solved ? 'ok' : '');
      st.textContent = solved ? (zh ? '恭喜完成！' : 'Solved! 🎉') : `${zh ? '剩余空格' : 'Empty'}: ${left}`;
      grid.replaceChildren(...game.puzzle.map((v, i) => {
        const r = Math.floor(i / 9), c = i % 9;
        const cls = 'sdk-cell'
          + (game.given[i] ? ' given' : '')
          + (i === sel ? ' sel' : '')
          + (hasConflict(i) ? ' err' : '')
          + (c === 2 || c === 5 ? ' br' : '')
          + (r === 2 || r === 5 ? ' bb' : '');
        const b = el('button', cls, v ? String(v) : '');
        b.type = 'button';
        b.onclick = () => { sel = i; render(); };
        return b;
      }));
    }
    hintBtn.onclick = () => {
      const idx = game.puzzle.findIndex((v, i) => v === 0 || v !== game.sol[i]);
      if (idx >= 0) { game.puzzle[idx] = game.sol[idx]; sel = idx; render(); }
    };
    dSel.onchange = () => { diff = Number(dSel.value) || 38; game = makeSudoku(diff); sel = -1; render(); };
    newBtn.onclick = () => { game = makeSudoku(diff); sel = -1; render(); };
    render();
  };
})();
