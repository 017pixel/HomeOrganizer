class CardStackManager {
  constructor(containerId, options) {
    this.container = document.getElementById(containerId);
    this.options = options;
    this.cards = [];
    $('#next-task').onclick = () => this.next();
    $('#complete-task').onclick = () => this.act('complete');
    $('#swap-task').onclick = () => this.act('swap');
    this.container.addEventListener('pointerdown', (e) => {
      const card = e.target.closest('.stack-current');
      if (!card || !this.pending?.length || this.busy || !e.isPrimary || e.button !== 0) return;
      this.drag = { card, id: e.pointerId, x: e.clientX, y: e.clientY };
      card.setPointerCapture(e.pointerId);
    });
    this.container.addEventListener('pointermove', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const { card, x, y } = this.drag;
      const dx = e.clientX - x,
        dy = e.clientY - y;
      card.style.transition = 'none';
      const turn = reduceMotion() ? 0 : Math.max(-12, Math.min(12, dx / 16));
      card.style.transform =
        'translate3d(' + dx + 'px,' + dy + 'px,0) rotateY(' + turn + 'deg) rotateZ(' + turn / 2 + 'deg)';
      const left = dx < 0;
      const indicator = $('#swipe-indicator');
      indicator.textContent =
        Math.abs(dx) > Math.abs(dy)
          ? left
            ? this.swapError() || 'Tauschen'
            : 'Erledigt'
          : dy < 0 && this.pending.length > 1
            ? 'Nächste'
            : '';
      indicator.style.opacity = Math.min(1, Math.max(0, (Math.max(Math.abs(dx), Math.abs(dy)) - 12) / 56));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.container.addEventListener(type, (event) => {
        if (event.pointerId !== this.drag?.id) return;
        const { card, x, y } = this.drag;
        this.drag = null;
        this.resetDrag(card);
        if (event.type !== 'pointerup') return;
        const dx = event.clientX - x,
          dy = event.clientY - y;
        if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy)) this.act(dx < 0 ? 'swap' : 'complete');
        else if (dy < -60 && -dy > Math.abs(dx)) this.next();
      });
    }
  }

  resetDrag(card) {
    card.style.transform = card.style.transition = '';
    $('#swipe-indicator').style.opacity = 0;
  }

  swapError() {
    if (this.pending[0]?.fixed) return 'Fest';
    return this.swapsRemaining ? '' : 'Tauschen (0)';
  }

  next() {
    if (this.busy || this.pending.length < 2) return;
    this.select(this.pending[1].id);
  }

  select(id) {
    if (this.busy) return;
    const index = this.pending.findIndex((t) => t.id === id);
    if (index <= 0) return;
    const leaving = this.container.querySelector('.stack-current');
    const start = getComputedStyle(leaving).transform;
    this.pending = [...this.pending.slice(index), ...this.pending.slice(0, index)];
    this.draw();
    if (reduceMotion()) return;
    leaving.animate(
      [
        { transform: start },
        { transform: 'translate3d(-12%, -26%, 28px) rotateX(10deg) rotateZ(-8deg)', offset: 0.38 },
        { transform: 'translate3d(-10%, -22%, -92px) rotateX(-4deg) rotateZ(-6deg)', offset: 0.6 }
      ],
      { duration: 440, easing: 'cubic-bezier(.27,.69,.32,1)' }
    );
  }

  async act(action) {
    const task = this.pending[0];
    if (!task || this.busy) return;
    if (action === 'swap' && this.swapError()) return showToast(this.swapError());
    this.busy = true;
    const card = this.container.querySelector('.stack-current');
    const distance = action === 'swap' ? -1 : 1;
    const animation = reduceMotion()
      ? null
      : card.animate(
          [
            { transform: getComputedStyle(card).transform, opacity: 1 },
            { transform: 'translateX(' + distance * 110 + '%) rotateZ(' + distance * 9 + 'deg)', opacity: 0 }
          ],
          { duration: 230, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }
        );
    try {
      const update = action === 'swap' ? this.options.onSwap : this.options.onComplete;
      const [plan] = await Promise.all([update(task), animation?.finished.catch(() => {})]);
      if (!plan) throw Error('Bitte lade den Plan neu.');
      const nextId =
        action === 'swap'
          ? plan.tasks[this.cards.findIndex((t) => t.id === task.id)]?.id
          : this.pending[1]?.id;
      this.loadCards(plan.tasks, plan, nextId);
    } catch (error) {
      showToast(error.message || 'Die Änderung konnte nicht gespeichert werden.');
    } finally {
      animation?.cancel();
      this.busy = false;
    }
  }

  loadCards(tasks, plan, firstId) {
    this.cards = tasks;
    this.date = plan.date;
    this.swapsRemaining = plan.swapsRemaining ?? 3;
    this.pending = tasks.filter((t) => t.status !== 'done');
    const index = this.pending.findIndex((t) => t.id === firstId);
    if (index > 0) this.pending = [...this.pending.slice(index), ...this.pending.slice(0, index)];
    this.draw();
  }

  draw() {
    const current = this.pending[0];
    const previous = new Map(Array.from(this.container.children, (node) => [node.dataset.taskId, node]));
    for (const node of previous.values())
      for (const animation of node.getAnimations()) {
        if (animation.transitionProperty === undefined) animation.cancel();
      }
    const active = [];
    this.pending.forEach((task, index) => {
      const node = previous.get(String(task.id)) || el('article', 'card');
      node.dataset.taskId = task.id;
      node.className = 'card ' + ['stack-current', 'stack-next', 'stack-prev'][index];
      node.setAttribute('aria-hidden', String(index !== 0));
      const title = el('h3', 'card-title');
      title.textContent = task.title;
      const meta = el('div', 'card-meta');
      meta.textContent = task.duration + ' min · ' + (task.fixed ? 'Fester Termin' : 'Frei einteilbar');
      node.replaceChildren(taskIcon(task.title), title, meta);
      active.push(node);
    });
    if (!current) {
      const card = el('article', 'card stack-current');
      const heading = el('h3', 'card-title');
      const message = el('div', 'card-meta');
      heading.textContent = this.cards.length ? 'Alles erledigt' : 'Heute ist nichts geplant';
      message.textContent = this.cards.length
        ? 'Für heute bist du fertig.'
        : 'Füge eine freie Aufgabe hinzu.';
      card.append(icon(this.cards.length ? 'done_all' : 'checklist'), heading, message);
      if (!this.cards.length) {
        const add = el('button', 'btn btn-primary');
        add.textContent = 'Aufgabe hinzufügen';
        add.onclick = () => openTaskModal();
        card.append(add);
      }
      active.push(card);
    }
    // Keep card nodes mounted so their perspective transitions can be interrupted.
    for (const node of previous.values()) if (!active.includes(node)) node.remove();
    for (const node of active) if (!node.isConnected) this.container.append(node);
    $('.plan-actions').hidden = !current || this.options.actionsHidden?.();
    $('#swap-task').disabled = !!this.swapError();
    $('#swap-label').textContent = this.swapError() || 'Tauschen (' + this.swapsRemaining + ')';
    $('#next-task').disabled = this.pending.length < 2;
    $('.plan-summary').hidden = !this.cards.length;
    $('#plan-progress').textContent =
      this.cards.length - this.pending.length + ' von ' + this.cards.length + ' erledigt';
    const rows = this.cards.map((task) => {
      const done = task.status === 'done';
      const row = el('button', 'plan-row');
      row.disabled = done;
      if (task === current) row.setAttribute('aria-current', 'true');
      const label = el('span');
      label.textContent = task.title;
      const duration = el('span', 'duration');
      duration.textContent = task.duration + ' min';
      row.append(done ? icon('check_circle') : el('span', 'mark'), label, duration);
      row.onclick = () => this.select(task.id);
      if (done) row.setAttribute('aria-label', task.title + ' erledigt');
      return row;
    });
    $('#plan-list').replaceChildren(...rows);
  }
}
window.CardStackManager = CardStackManager;
