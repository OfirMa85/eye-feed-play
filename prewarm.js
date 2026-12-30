// Gets the browser to compile the game's shaders while the game downloads, many at once, so that it finds them ready
// (Unity asks for them one at a time and freezes the page for each). What counts for the browser's cache to know a
// program again: the same source, the same vertex inputs bound, the same extensions switched on, and its link status
// asked for. The list is shaders.json.gz (record with probe.js, pack with pack.py). When it fails, the game just loads as before.
window.prewarm = async progress => {
  const start = performance.now();
  try {
    const packed = await fetch('shaders.json.gz'); if (!packed.ok) return;
    const { texts, calls, progs } = await new Response(packed.body.pipeThrough(new DecompressionStream('gzip'))).json();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' }); if (!gl) return;
    for (const e of gl.getSupportedExtensions()) if (!e.includes('lose_context') && !e.includes('debug')) gl.getExtension(e);
    const many = gl.getExtension('KHR_parallel_shader_compile');
    const pause = ms => new Promise(r => { const c = new MessageChannel(); if (ms) setTimeout(r, ms); else { c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); } });
    const shaders = new Map(), waiting = [];
    const shader = (type, i) => {
      if (!shaders.has(i)) { const s = gl.createShader(type); gl.shaderSource(s, texts[i]); gl.compileShader(s); shaders.set(i, s); }
      return shaders.get(i);
    };
    let done = 0; progress(0, progs.length);
    for (const [v, f, c] of progs) {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, v)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, f));
      for (const [kind, a, b] of calls[c]) if (kind === 'attr') gl.bindAttribLocation(p, a, b); else if (kind === 'param') gl.programParameteri(p, a, b);
      gl.linkProgram(p);
      if (many) waiting.push(p); else { gl.getProgramParameter(p, gl.LINK_STATUS); progress(++done, progs.length); await pause(0); }
    }
    while (waiting.length) {
      await pause(30);
      for (let i = waiting.length - 1; i >= 0; i--)
        if (gl.getProgramParameter(waiting[i], many.COMPLETION_STATUS_KHR)) { gl.getProgramParameter(waiting[i], gl.LINK_STATUS); waiting.splice(i, 1); progress(++done, progs.length); }
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) { console.warn('[Prewarm] skipped: ' + e); }
  console.log('[Prewarm] ' + Math.round(performance.now() - start) + ' ms');
};
