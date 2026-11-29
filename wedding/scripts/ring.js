// Orthographic software renderer for the polished band. Its silhouette and lighting
// are rotationally symmetric, so only the engraved material changes during a drag.
function createRing(canvas, labels, polish) {
  const ctx = canvas.getContext('2d');
  const tau = 2 * Math.PI;
  const tilt = 0.30;
  const sin = Math.sin(tilt), cos = Math.cos(tilt);
  const texWidth = 4096, texHeight = 128;
  // The original studio finish is projected from the fixed camera. Keep it
  // separate from the cylindrical UVs so rotating a word never rotates a highlight.
  const finish = document.createElement('canvas');
  const relief = document.createElement('canvas');
  const finishCtx = finish.getContext('2d');
  const reliefCtx = relief.getContext('2d');
  let surfaces, image, engraving;
  let lastAngle = 0;

  function engraveText(inner) {
    const tile = document.createElement('canvas');
    tile.width = texWidth;
    tile.height = texHeight;
    const pen = tile.getContext('2d');
    pen.fillStyle = '#fff';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = inner ? '52px Georgia, serif' : 'italic 76px Georgia, serif';
    if (inner) {
      // The rear inner wall faces the camera, reversing the circumference.
      pen.translate(texWidth / 2, 0);
      pen.scale(-1, 1);
      pen.fillText('Beatriz & Daniel · 26-06-2027', 0, texHeight / 2);
    } else {
      labels.forEach((text, i) => {
        // Duplicate the first label across the seam of the cylindrical UV map.
        const x = texWidth * i / labels.length;
        pen.fillText(text, x, texHeight / 2, texWidth / labels.length * .88);
        if (!i) pen.fillText(text, texWidth, texHeight / 2);
      });
    }
    const data = pen.getImageData(0, 0, texWidth, texHeight).data;
    // Mill a shallow V groove: successively inset the glyph contours. The bevel
    // normals are the gradient of this depth field in the gold's tangent plane.
    let layer = new Uint8Array(texWidth * texHeight);
    const depth = new Float32Array(layer.length);
    for (let i = 0; i < layer.length; i++) layer[i] = data[4*i+3];
    for (let pass = 0; pass < 5; pass++) {
      const next = new Uint8Array(layer.length);
      for (let y = 1; y < texHeight-1; y++) {
        for (let x = 0; x < texWidth; x++) {
          const i = y*texWidth+x;
          if (!layer[i]) continue;
          depth[i] += layer[i]/255;
          next[i] = Math.min(layer[i-texWidth],layer[i+texWidth],
            layer[y*texWidth+((x-1)&4095)],layer[y*texWidth+((x+1)&4095)]);
        }
      }
      layer = next;
    }
    return depth;
  }

  function lightFinish() {
    if (!polish.complete || !polish.naturalWidth) return;
    const {width, height} = canvas;
    finishCtx.clearRect(0, 0, width, height);
    finishCtx.drawImage(polish, 0, 0, width, height);
    // Broad warm fill for the recessed dedication; a gentler reflection along
    // the convex front face. Source-atop preserves the hole and feathered edges.
    finishCtx.save();
    finishCtx.globalCompositeOperation = 'source-atop';
    for (const [y, spread, strength] of [[.265, .18, .52], [.77, .20, .36]]) {
      finishCtx.save();
      finishCtx.translate(width * .5, height * y);
      finishCtx.scale(width * .36, height * spread);
      const light = finishCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
      light.addColorStop(0, `rgba(255, 245, 214, ${strength})`);
      light.addColorStop(1, 'rgba(255, 245, 214, 0)');
      finishCtx.fillStyle = light;
      finishCtx.fillRect(-1, -1, 2, 2);
      finishCtx.restore();
    }
    finishCtx.restore();
    draw(lastAngle);
  }

  function buildSurface() {
    const width = Math.min(1152, Math.max(420, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))));
    const height = Math.round(width * 866/1817);
    canvas.width = width;
    canvas.height = height;
    finish.width = relief.width = width;
    finish.height = relief.height = height;
    image = reliefCtx.createImageData(width,height);
    const depths = new Float32Array(width*height).fill(-Infinity);
    surfaces = [];
    const scale = width * .431;
    const profile = [];
    // Rounded rectangular cross section, swept through a full revolution.
    for (let j=0; j<=64; j++) {
      const a = tau*j/64;
      const c = Math.cos(a), s = Math.sin(a);
      const r = .915 + .085*Math.sign(c)*Math.pow(Math.abs(c),.62);
      const y = .152*Math.sign(s)*Math.pow(Math.abs(s),.66);
      profile.push({r,y});
    }
    const normals = profile.map((_, j) => {
      const prev = profile[(j+63)%64], next = profile[(j+1)%64];
      const radial = next.y-prev.y, vertical = prev.r-next.r;
      const length = Math.hypot(radial,vertical);
      return [radial/length,vertical/length];
    });
    const uv = new Float32Array(width*height);
    const vmap = new Float32Array(width*height);
    const faces = new Int8Array(width*height);
    const slopes = new Float32Array(width*height);
    // Each horizontal slice projects to an ellipse. Intersect its swept strips
    // with each pixel column, keeping the nearest surface along the view ray.
    for (let j=0;j<64;j++) {
      const a=profile[j], b=profile[j+1];
      const dy=b.y-a.y;
      for (let px=0;px<width;px++) {
        const x=(px+.5-width/2)/scale;
        if (Math.abs(x)>=Math.min(a.r,b.r)) continue;
        for (const side of [-1,1]) {
          const za=side*Math.sqrt(a.r*a.r-x*x), zb=side*Math.sqrt(b.r*b.r-x*x);
          const ya=height/2-scale*(a.y*cos-za*sin);
          const yb=height/2-scale*(b.y*cos-zb*sin);
          for(let py=Math.max(0,Math.ceil(Math.min(ya,yb)-.5));py < Math.min(height,Math.max(ya,yb)-.5);py++) {
            const t=(py+.5-ya)/(yb-ya), z=za+t*(zb-za), y=a.y+t*dy;
            const d=z*cos+y*sin, i=py*width+px;
            if(d<=depths[i]) continue;
            depths[i]=d;
            const theta=Math.atan2(x,z);
            const nr=normals[j][0]*(1-t)+normals[j+1][0]*t;
            const inner = nr < 0;
            uv[i]=theta/tau*texWidth;
            vmap[i]=(.5-y/.28)*texHeight;
            faces[i]=Math.abs(nr)>.82 && vmap[i]>1 && vmap[i]<texHeight-2 ? (inner?-1:1):0;
            slopes[i]=Math.cos(theta)*.5-Math.sin(theta)*.7;
          }
        }
      }
    }
    for(let i=0;i<faces.length;i++) if(faces[i]) surfaces.push(i);
    engraving={uv,vmap,faces,slopes};
    lightFinish();
  }

  const outer=engraveText(false), inner=engraveText(true);
  function draw(angle) {
    lastAngle=angle;
    if(!engraving || !polish.complete || !polish.naturalWidth) return;
    const shift=angle/360*texWidth;
    const {uv,vmap,faces,slopes}=engraving;
    const pixels=image.data;
    pixels.fill(0);
    for(const i of surfaces) {
      const map=faces[i]>0?outer:inner;
      const u=Math.floor(uv[i]-shift)&4095;
      const row=Math.floor(vmap[i])*texWidth, k=row+u;
      const depth=map[k];
      if(!depth) continue;
      const du=map[row+((u+1)&4095)]-map[row+((u-1)&4095)];
      const dv=map[k+texWidth]-map[k-texWidth];
      const bevel=(du*slopes[i]+dv*.75)*.19;
      // Amber recess with a pale cut edge facing the same fixed softbox.
      const shadow = .16 * Math.min(4.1, depth) - bevel;
      const offset = i * 4;
      pixels[offset] = shadow >= 0 ? 54 : 255;
      pixels[offset+1] = shadow >= 0 ? 34 : 248;
      pixels[offset+2] = shadow >= 0 ? 17 : 218;
      pixels[offset+3] = Math.min(.85, Math.abs(shadow)) * 255;
    }
    reliefCtx.putImageData(image,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(finish,0,0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(relief,0,0);
    ctx.globalCompositeOperation = 'source-over';
  }
  polish.addEventListener('load', lightFinish, {once:true});
  buildSurface();
  let previousWidth=canvas.clientWidth;
  new ResizeObserver(() => {
    if(canvas.clientWidth!==previousWidth) {
      previousWidth=canvas.clientWidth;
      buildSurface();
    }
  }).observe(canvas);
  return draw;
}
