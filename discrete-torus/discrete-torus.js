/*!
 * discrete-torus.js — Plugin Chart.js « discreteTorus »
 * ------------------------------------------------------
 * Tore discret  𝕋² = ℝ²/Λ  avec  Λ = A₂  (treillis hexagonal / triangulaire)
 *
 * Base :  a₁ = (s, 0),  a₂ = (s/2, s·√3/2),  Λ = { m·a₁ + n·a₂ | m,n ∈ ℤ }
 * Un point de Λ est placé au centre du radar : le fond du radar devient une
 * copie du tore, les bords opposés du domaine fondamental étant identifiés.
 *
 * Couches dessinées (ordre) :
 *   1. showGrid        — 3 familles de droites du treillis A₂ (0°, 60°, 120°),
 *                        espacées de s·√3/2  (2 ou 3 familles selon l'option)
 *   2. showLattice     — les points m·a₁ + n·a₂ de Λ
 *   3. showFundamental — domaine fondamental : losange 60°/120° (copie de 𝕋²)
 *   4. showHexCell     — cellule de Wigner–Seitz : hexagone régulier,
 *                        rayon circonscrit s/√3, rayon inscrit s/2
 *   5. showWrap        — flèches d'identification des bords opposés :
 *                        flèche simple (bords ∥ a₂, recollement par a₁),
 *                        double flèche (bords ∥ a₁, recollement par a₂)
 *   6. showLabel       — étiquette 𝕋² = ℝ²/Λ, Λ = A₂ (tracée après les données)
 *
 * Options : options.plugins.discreteTorus
 *   enabled          (bool)   — active/désactive tout le fond        [true]
 *   cellSize         (number) — pas s de Λ, en pixels               [34]
 *   families         (2|3)    — nombre de familles de droites       [3]
 *   clip             ('circle'|'rect'|false) — zone de découpe      ['circle']
 *   showGrid / showLattice / showFundamental / showHexCell /
 *   showWrap / showLabel      (bool) — interrupteurs par couche     [true]
 *   label            (string) — texte de l'étiquette
 *   lineWidth        (number) — épaisseur du treillis               [1]
 *   shapeLineWidth   (number) — épaisseur losange / hexagone        [2]
 *   wrapOffset       (number) — décalage des flèches vers l'extérieur [6]
 *   colors           (object) — {grid, lattice, fundamental,
 *                                hexCell, wrap, label}
 *
 * S'utilise avec un chart radar (scale « r ») : la géométrie est lue dans
 * chart.scales.r (xCenter, yCenter, drawingArea).
 *
 * MIT License — JHLambert / Lombard Web Services
 */
(function (global) {
  'use strict';

  var Chart = global.Chart;
  if (!Chart || typeof Chart.register !== 'function') {
    console.error('[discreteTorus] Chart.js doit être chargé avant discrete-torus.js');
    return;
  }

  var SQRT3 = Math.sqrt(3);
  var PI = Math.PI;

  var DEFAULTS = {
    enabled: true,
    cellSize: 34,            // pas s de Λ, en pixels
    families: 3,             // 2 ou 3 familles de droites
    clip: 'circle',          // 'circle' | 'rect' | false
    showGrid: true,
    showLattice: true,
    showFundamental: true,
    showHexCell: true,
    showWrap: true,
    showLabel: true,
    label: '𝕋² = ℝ²/Λ,  Λ = A₂',
    lineWidth: 1,
    shapeLineWidth: 2,
    wrapOffset: 6,
    colors: {
      grid: 'rgba(120, 160, 230, 0.30)',      // bleu pâle
      lattice: 'rgba(30, 90, 200, 0.80)',     // bleu (points)
      fundamental: 'rgba(220, 60, 60, 0.90)', // rouge (losange)
      hexCell: 'rgba(0, 170, 170, 0.90)',     // turquoise (hexagone)
      wrap: 'rgba(255, 140, 0, 0.95)',        // orange (flèches)
      label: 'rgba(80, 80, 80, 0.95)'
    }
  };

  // -------------------------------------------------------------------------
  // Utilitaires
  // -------------------------------------------------------------------------
  function num(v, d) {
    return typeof v === 'number' && isFinite(v) ? v : d;
  }

  function normalize(opts) {
    var o = opts || {};
    var d = DEFAULTS;
    var fam = Math.round(num(o.families, d.families));
    return {
      enabled: o.enabled !== false,
      cellSize: Math.max(4, num(o.cellSize, d.cellSize)),
      families: fam < 2 ? 2 : (fam > 3 ? 3 : fam),
      clip: o.clip === undefined ? d.clip : o.clip,
      showGrid: o.showGrid !== false,
      showLattice: o.showLattice !== false,
      showFundamental: o.showFundamental !== false,
      showHexCell: o.showHexCell !== false,
      showWrap: o.showWrap !== false,
      showLabel: o.showLabel !== false,
      label: typeof o.label === 'string' ? o.label : d.label,
      lineWidth: Math.max(0.5, num(o.lineWidth, d.lineWidth)),
      shapeLineWidth: Math.max(0.5, num(o.shapeLineWidth, d.shapeLineWidth)),
      wrapOffset: num(o.wrapOffset, d.wrapOffset),
      colors: Object.assign({}, d.colors, o.colors || {})
    };
  }

  /**
   * Géométrie du chart : centre + rayon de dessin (échelle radar « r »).
   * Retourne null si le radar n'est pas encore dimensionné.
   */
  function geometry(chart, o) {
    var rs = chart.scales && chart.scales.r;
    if (!rs || !(rs.drawingArea > 0)) return null;
    var cx = rs.xCenter;
    var cy = rs.yCenter;
    if (!isFinite(cx) || !isFinite(cy)) return null;

    var g = {
      cx: cx,
      cy: cy,
      radius: rs.drawingArea,
      s: o.cellSize
    };
    // Base A₂ (repère mathématique, y vers le haut — conversion canvas plus bas)
    g.a1 = { x: g.s, y: 0 };
    g.a2 = { x: g.s / 2, y: (g.s * SQRT3) / 2 };
    // Espacement perpendiculaire entre deux droites consécutives d'une famille
    g.d = (g.s * SQRT3) / 2;

    // Rayon à couvrir : cercle du radar, ou demi-diagonale du chartArea
    // selon que l'on découpe ou non en cercle.
    g.bound = g.radius;
    if (o.clip !== 'circle' && chart.chartArea) {
      var a = chart.chartArea;
      g.bound = Math.max(g.bound, Math.hypot(a.right - a.left, a.bottom - a.top) / 2);
    }
    return g;
  }

  function applyClip(ctx, chart, g, o) {
    if (o.clip === 'circle') {
      ctx.beginPath();
      ctx.arc(g.cx, g.cy, g.radius, 0, PI * 2);
      ctx.clip();
    } else if (o.clip === 'rect' && chart.chartArea) {
      var a = chart.chartArea;
      ctx.beginPath();
      ctx.rect(a.left, a.top, a.right - a.left, a.bottom - a.top);
      ctx.clip();
    }
    // false → pas de découpe
  }

  // -------------------------------------------------------------------------
  // 1. Treillis A₂ : 3 familles de droites (0°, 60°, 120°)
  // -------------------------------------------------------------------------
  function drawGrid(ctx, g, o) {
    var angles = [0, PI / 3, (2 * PI) / 3];
    var kMax = Math.ceil(g.bound / g.d) + 1;
    ctx.save();
    ctx.strokeStyle = o.colors.grid;
    ctx.lineWidth = o.lineWidth;
    for (var f = 0; f < o.families; f++) {
      var th = angles[f];
      var dx = Math.cos(th), dy = Math.sin(th);   // direction des droites
      var nx = -dy, ny = dx;                      // normale (espacement d)
      ctx.beginPath();
      for (var k = -kMax; k <= kMax; k++) {
        var ox = k * g.d * nx;
        var oy = k * g.d * ny;
        // Demi-longueur généreuse : le clip fait le reste
        var t = 2 * (g.bound + Math.abs(k) * g.d);
        // repère math (y ↑) → canvas (y ↓)
        ctx.moveTo(g.cx + (ox - t * dx), g.cy - (oy - t * dy));
        ctx.lineTo(g.cx + (ox + t * dx), g.cy - (oy + t * dy));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 2. Les points de Λ : m·a₁ + n·a₂
  // -------------------------------------------------------------------------
  function drawLattice(ctx, g, o) {
    var mMax = Math.ceil((2 * g.bound) / g.s) + 1;
    var rad = Math.max(1.2, o.lineWidth + 0.8);
    ctx.save();
    ctx.fillStyle = o.colors.lattice;
    for (var m = -mMax; m <= mMax; m++) {
      for (var n = -mMax; n <= mMax; n++) {
        var x = m * g.a1.x + n * g.a2.x;
        var y = m * g.a1.y + n * g.a2.y;
        if (Math.sqrt(x * x + y * y) > g.bound) continue;
        ctx.beginPath();
        ctx.arc(g.cx + x, g.cy - y, rad, 0, PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Sommets du losange fondamental (ordonnés autour du contour)
  // -------------------------------------------------------------------------
  function rhombusVertices(g) {
    var a1 = g.a1, a2 = g.a2;
    return [
      { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 },   // P1 (haut-droite)
      { x: (a1.x - a2.x) / 2, y: (a1.y - a2.y) / 2 },   // P2 (bas-droite)
      { x: (a2.x - a1.x) / 2, y: (a2.y - a1.y) / 2 },   // P3 (haut-gauche)
      { x: -(a1.x + a2.x) / 2, y: -(a1.y + a2.y) / 2 }  // P4 (bas-gauche)
    ];
  }

  // -------------------------------------------------------------------------
  // 3. Domaine fondamental : losange 60°/120° (copie de 𝕋²)
  // -------------------------------------------------------------------------
  function drawFundamental(ctx, g, o) {
    var V = rhombusVertices(g);
    var ring = [V[0], V[1], V[3], V[2]]; // contour P1 → P2 → P4 → P3
    ctx.save();
    ctx.strokeStyle = o.colors.fundamental;
    ctx.lineWidth = o.shapeLineWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (var i = 0; i < ring.length; i++) {
      var X = g.cx + ring[i].x;
      var Y = g.cy - ring[i].y;
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 4. Cellule de Wigner–Seitz : hexagone régulier (Voronoi de A₂)
  //    rayon circonscrit s/√3, sommets à 30° + k·60°
  // -------------------------------------------------------------------------
  function drawHexCell(ctx, g, o) {
    var R = g.s / SQRT3;
    ctx.save();
    ctx.strokeStyle = o.colors.hexCell;
    ctx.lineWidth = o.shapeLineWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var th = PI / 6 + (i * PI) / 3; // 30° + k·60°
      var X = g.cx + R * Math.cos(th);
      var Y = g.cy - R * Math.sin(th);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 5. Flèches d'identification des bords opposés (recollement du tore)
  // -------------------------------------------------------------------------
  function strokeArrow(ctx, a, b, head) {
    var ang = Math.atan2(b.y - a.y, b.x - a.x);
    var sp = 0.42; // demi-ouverture de la pointe
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(ang - sp), b.y - head * Math.sin(ang - sp));
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(ang + sp), b.y - head * Math.sin(ang + sp));
    ctx.stroke();
  }

  /**
   * Flèche le long de l'arête A→B, décalée vers l'extérieur du losange.
   * count = 1 → flèche unique, count = 2 → double flèche (parallèles).
   */
  function edgeArrow(ctx, g, A, B, count, o) {
    var mx = (A.x + B.x) / 2;
    var my = (A.y + B.y) / 2;
    var ml = Math.sqrt(mx * mx + my * my) || 1;
    var ox = (mx / ml) * o.wrapOffset; // offset vers l'extérieur
    var oy = (my / ml) * o.wrapOffset;
    var dx = B.x - A.x;
    var dy = B.y - A.y;
    var dl = Math.sqrt(dx * dx + dy * dy) || 1;
    var px = -dy / dl; // perpendiculaire à l'arête
    var py = dx / dl;
    var spreads = count === 1 ? [0] : [-3.5, 3.5];
    for (var i = 0; i < spreads.length; i++) {
      var sp = spreads[i];
      strokeArrow(
        ctx,
        { x: g.cx + A.x + ox + px * sp, y: g.cy - (A.y + oy + py * sp) },
        { x: g.cx + B.x + ox + px * sp, y: g.cy - (B.y + oy + py * sp) },
        7
      );
    }
  }

  function drawWrap(ctx, g, o) {
    var V = rhombusVertices(g);
    var P1 = V[0], P2 = V[1], P3 = V[2], P4 = V[3];
    ctx.save();
    ctx.strokeStyle = o.colors.wrap;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.3, o.lineWidth + 0.5);

    // Paire d'arêtes parallèles à a₂ (gauche / droite) : recollement par a₁
    // → flèche simple, même direction +a₂ sur les deux bords
    edgeArrow(ctx, g, P4, P3, 1, o); // bord gauche  : P4 → P3 (= +a₂)
    edgeArrow(ctx, g, P2, P1, 1, o); // bord droit   : P2 → P1 (= +a₂)

    // Paire d'arêtes parallèles à a₁ (haut / bas) : recollement par a₂
    // → double flèche, même direction +a₁ sur les deux bords
    edgeArrow(ctx, g, P3, P1, 2, o); // bord haut    : P3 → P1 (= +a₁)
    edgeArrow(ctx, g, P4, P2, 2, o); // bord bas     : P4 → P2 (= +a₁)

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 6. Étiquette 𝕋² = ℝ²/Λ, Λ = A₂ (tracée après les données)
  // -------------------------------------------------------------------------
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawLabel(ctx, g, o) {
    ctx.save();
    ctx.font = '600 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var w = ctx.measureText(o.label).width;
    var x = g.cx;
    var y = g.cy - g.radius + 17; // juste à l'intérieur du cercle, en haut
    roundRectPath(ctx, x - w / 2 - 9, y - 10, w + 18, 20, 8);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();
    ctx.fillStyle = o.colors.label;
    ctx.fillText(o.label, x, y);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Plugin
  // -------------------------------------------------------------------------
  var discreteTorus = {
    id: 'discreteTorus',
    defaults: DEFAULTS,

    /** Fond du radar : treillis + losange + hexagone + flèches (sous les données) */
    beforeDraw: function (chart, args, opts) {
      var o = normalize(opts);
      if (!o.enabled) return;
      var g = geometry(chart, o);
      if (!g) return;

      var ctx = chart.ctx;
      ctx.save();
      applyClip(ctx, chart, g, o);
      if (o.showGrid) drawGrid(ctx, g, o);
      if (o.showLattice) drawLattice(ctx, g, o);
      if (o.showFundamental) drawFundamental(ctx, g, o);
      if (o.showHexCell) drawHexCell(ctx, g, o);
      if (o.showWrap) drawWrap(ctx, g, o);
      ctx.restore();
    },

    /** Étiquette du tore : au-dessus des données, sous le tooltip */
    afterDatasetsDraw: function (chart, args, opts) {
      var o = normalize(opts);
      if (!o.enabled || !o.showLabel || !o.label) return;
      var g = geometry(chart, o);
      if (!g) return;
      drawLabel(chart.ctx, g, o);
    }
  };

  Chart.register(discreteTorus);

  // Exposé pour tests éventuels
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = discreteTorus;
  }
})(typeof window !== 'undefined' ? window : globalThis);
