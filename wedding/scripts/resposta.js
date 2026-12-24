(() => {
  const panel = document.getElementById('rsvp');
  const get = selector => panel.querySelector(selector);
  const title = get('h2');
  const lookup = get('#find-invitation');
  const input = lookup.querySelector('input');
  const answers = get('#reply-answers');
  const names = get('#reply-names');
  const people = get('#reply-people');
  const status = get('#reply-status');
  const challenge = get('#reply-challenge');
  const steps = panel.querySelectorAll('[data-step]');
  let expiry, cooldown, widget, active;
  let lockedUntil = 0;
  let turnstileScript;
  const offline = 'Não foi possível contactar o site. Verifique a ligação e tente novamente.';
  const expired = 'O convite expirou. Volte a procurar o seu nome.';

  function show(step, heading, focus = true) {
    for (const element of steps) element.hidden = element.dataset.step !== step;
    title.textContent = heading;
    status.textContent = '';
    if (focus && !panel.hidden && !panel.inert) {
      title.focus({ preventScroll:true });
      title.scrollIntoView({ block:'start' });
    }
  }

  function notify(message) {
    status.textContent = message;
    if (message && !panel.hidden && !panel.inert) status.scrollIntoView({ block:'nearest' });
  }

  function updateButtons() {
    panel.querySelectorAll('button').forEach(button => {
      button.disabled = !!active || (button.type === 'submit' && Date.now() < lockedUntil);
    });
    input.readOnly = !!active;
    for (const field of people.children) field.disabled = !!active;
  }

  function clearChallenge() {
    if (widget != null) window.turnstile.remove(widget);
    widget = null;
    challenge.hidden = true;
  }

  function forget() {
    clearTimeout(expiry);
    lookup.reset();
    names.replaceChildren();
    people.replaceChildren();
    clearChallenge();
  }

  function restart(focus = true) {
    forget();
    show('lookup', 'Resposta', focus);
  }

  // Load the verification widget only when the server requests a challenge.
  async function verify() {
    if (!panel.dataset.sitekey) return notify('Aguarde um minuto e volte a tentar.');
    if (!turnstileScript) {
      turnstileScript = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
    }
    try {
      await turnstileScript;
      if (panel.id !== 'rsvp' || lookup.parentElement.hidden) return;
      challenge.hidden = false;
      notify('Conclua a verificação para continuar.');
      if (widget != null) return window.turnstile.reset(widget);
      widget = window.turnstile.render(challenge, {
        sitekey: panel.dataset.sitekey, action:'rsvp_lookup', language:'pt', theme:'light',
        size:challenge.clientWidth < 300 ? 'compact' : 'flexible',
        callback: token => { if (!active && input.value.trim()) find(token); },
        'error-callback': () => { notify('Verificação indisponível. Tente novamente mais tarde.'); return true; },
      });
    } catch {
      turnstileScript = null;
      notify(offline);
    }
  }

  async function send(action, payload, success) {
    if (active || Date.now() < lockedUntil) return;
    if (location.protocol === 'file:') return notify('Abra o convite no site para responder.');
    const controller = new AbortController();
    active = controller;
    updateButtons();
    const timeout = setTimeout(() => controller.abort(), 20000);
    status.textContent = action === 'lookup' ? 'A procurar o convite…' : 'A enviar a resposta…';
    try {
      const response = await fetch('/api/rsvp/' + action, {
        method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
        headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify(payload), signal:controller.signal,
      });
      const result = await response.json();
      if (active !== controller) return;
      if (action === 'lookup' && widget != null) clearChallenge();
      if (response.ok) {
        success(result);
        return;
      }
      if (response.status === 401) restart();
      if (response.status === 404 && !panel.hidden) input.select();
      if (response.status === 403 && result.challenge) {
        // Never start a loop of automatic lookups when token verification fails.
        if (payload.turnstileToken) notify('Não foi possível validar a verificação. Tente novamente.');
        else void verify();
        return;
      }
      if (response.status === 429) {
        lockedUntil = Date.now() + (Number(response.headers.get('Retry-After')) || 60) * 1000;
        clearTimeout(cooldown);
        cooldown = setTimeout(() => {
          lockedUntil = 0;
          status.textContent = 'Já pode tentar novamente.';
          updateButtons();
        }, lockedUntil - Date.now());
      }
      notify(result.message || offline);
    } catch {
      if (active === controller) notify(action === 'submit'
        ? 'Não foi possível confirmar a receção. Verifique a ligação e tente novamente.'
        : offline);
    } finally {
      clearTimeout(timeout);
      if (active === controller) {
        active = null;
        updateButtons();
      }
    }
  }

  function welcome() {
    const list = [...names.children].map(element => element.textContent);
    get('#reply-group').hidden = list.length <= 2;
    const greeting = list.length <= 2 ? 'Olá, ' + list.join(' e ') + '!' : 'Olá a todos!';
    get('[data-step="welcome"] .lead').textContent =
      'É uma alegria partilhar este dia ' + (list.length === 1 ? 'consigo.' : 'convosco.');
    show('welcome', greeting);
  }

  function find(turnstileToken) {
    send('lookup', { name:input.value.trim(), turnstileToken }, ({ members }) => {
      if (!Array.isArray(members) || !members.length) throw Error();
      forget();
      members.forEach(({ name, ref }, index) => {
        const item = document.createElement('li');
        item.textContent = name;
        names.append(item);
        const field = get('#reply-person').content.querySelector('fieldset').cloneNode(true);
        field.querySelector('legend').textContent = name;
        field.dataset.ref = ref;
        const notes = field.querySelector('textarea');
        const radios = field.querySelectorAll('input');
        for (const radio of radios) radio.name = 'attendance-' + index;
        field.addEventListener('change', () => {
          const attending = field.querySelector(':checked')?.value === 'yes';
          notes.disabled = !attending;
          notes.parentElement.hidden = !attending;
        });
        people.append(field);
      });
      welcome();
      expiry = setTimeout(() => {
        if (active) return;
        restart(false);
        notify(expired);
      }, 15 * 60 * 1000);
    });
  }

  lookup.addEventListener('submit', event => {
    event.preventDefault();
    find();
  });
  get('#reply-continue').onclick = () => show('answer', 'Confirmar presença');
  get('#reply-back').onclick = welcome;
  panel.querySelectorAll('[data-restart]').forEach(button => button.onclick = () => restart());
  answers.addEventListener('submit', event => {
    event.preventDefault();
    const replies = [...people.children].map(field => {
      const attendance = field.querySelector(':checked').value;
      return { ref:field.dataset.ref, attendance,
        dietaryNotes:attendance === 'yes' ? field.querySelector('textarea').value.trim() : undefined };
    });
    send('submit', { answers:replies }, result => {
      if (!result.message) throw Error();
      forget();
      get('#reply-receipt').textContent = result.message;
      show('thanks', 'Resposta recebida');
    });
  });
  window.addEventListener('pagehide', () => {
    active?.abort();
    active = null;
    restart(false);
    updateButtons();
  });
  updateButtons();
})();
