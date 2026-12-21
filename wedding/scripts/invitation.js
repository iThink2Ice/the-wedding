// A guest's display name lives in the URL fragment. Never use it as markup,
// an RSVP identity, or a credential.
const guest = new URLSearchParams(location.hash.slice(1)).get('para')?.trim().slice(0, 80);
if (guest) {
  document.querySelector('.guest').textContent = guest;
  history.replaceState(null, '', location.pathname + location.search);
}

const preview = new URLSearchParams(location.search).get('galeria') === 'preview';
const afterWedding = Date.now() >= Date.parse('2027-06-27T12:00:00+01:00');
if (preview || afterWedding) {
  const panel = document.getElementById('rsvp');
  const template = document.getElementById('album-template');
  const album = template.content.querySelector('.album');
  if (album.dataset.sample === 'true') {
    if (preview) template.content.querySelector('.pending').textContent = 'Pré-visualização com as aguarelas do convite.';
    else album.remove();
  }
  panel.id = 'galeria';
  panel.replaceChildren(template.content);
  const canvas = document.querySelector('.wheel canvas');
  const labels = JSON.parse(canvas.dataset.labels);
  labels[Array.from(document.querySelectorAll('.panel')).indexOf(panel)] = 'Galeria';
  canvas.dataset.labels = JSON.stringify(labels);
  document.querySelector('.welcome').textContent = 'Obrigado por celebrarem connosco.';
  document.querySelector('#inicio h2').textContent = '26-06-2027';
  document.querySelector('#inicio .lead').textContent = 'Guardamos este dia no coração.';
  document.querySelector('.calendar').remove();
  document.querySelector('#countdown').remove();
  if (location.hash === '#rsvp') history.replaceState(null, '', '#galeria');

  const items = [...panel.querySelectorAll('.album button')];
  const viewer = panel.querySelector('dialog');
  const photo = viewer.querySelector('img');
  let current = 0;
  function show(index) {
    current = (index + items.length) % items.length;
    const source = items[current].querySelector('img');
    photo.src = source.src;
    photo.alt = source.alt;
    viewer.querySelector('span').textContent = (current + 1) + ' / ' + items.length;
  }
  items.forEach((item, index) => item.addEventListener('click', () => {
    viewer.showModal();
    show(index);
  }));
  viewer.querySelector('.close').onclick = () => viewer.close();
  viewer.querySelector('.controls button:first-child').onclick = () => show(current - 1);
  viewer.querySelector('.controls button:last-child').onclick = () => show(current + 1);
  viewer.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'ArrowLeft') show(current - 1);
    if (event.key === 'ArrowRight') show(current + 1);
  });
  window.addEventListener('hashchange', () => viewer.close());
}

const reply = document.querySelector('#rsvp form');
if (reply) {
  const envelope = reply.querySelector('.envelope');
  reply.addEventListener('input', () => {
    envelope.hidden = true;
    reply.querySelector('output').textContent = '';
  });
  reply.addEventListener('submit', event => {
    event.preventDefault();
    envelope.hidden = false;
    reply.querySelector('output').textContent = 'Teste concluído. Nenhuma resposta foi enviada ou guardada.';
    reply.querySelector('output').scrollIntoView({block:'nearest'});
  });
}
