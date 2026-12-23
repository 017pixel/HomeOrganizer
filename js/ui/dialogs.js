function showSheet(selector) {
  const dialog = $(selector);
  if (dialog.open) return dialog;
  dialog.returnValue = '';
  dialog.onclick = (event) => {
    if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
  };
  dialog.showModal();
  dialog.scrollTop = 0;
  return dialog;
}

function confirmAction(title, message, label, danger = true) {
  $('#confirm-title').textContent = title;
  $('#confirm-message').textContent = message;
  const action = $('#confirm-action');
  action.textContent = label;
  action.className = danger ? 'btn btn-danger' : 'btn btn-primary';
  const dialog = showSheet('#confirm-dialog');
  action.onclick = () => dialog.close('yes');
  return new Promise((resolve) =>
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true })
  );
}

function openTutorial() {
  let index = 0;
  const slides = $('#tutorial-slides');
  const next = $('#tutorial-next');
  const back = $('#tutorial-back');
  function update() {
    slides.style.transform = 'translateX(' + -index * 100 + '%)';
    Array.from(slides.children).forEach((slide, i) => {
      slide.inert = i !== index;
    });
    $('#tutorial-count').textContent = index + 1 + ' von 3';
    back.disabled = index === 0;
    next.textContent = index === 2 ? 'Fertig' : 'Weiter';
    $('#tutorial-backdrop').setAttribute('aria-labelledby', slides.children[index].querySelector('h2').id);
  }
  update();
  const dialog = showSheet('#tutorial-backdrop');
  $('#tutorial-title').focus({ preventScroll: true });
  dialog.onclose = () => localStorage.setItem('onboardingSeen', '1');
  back.onclick = () => {
    index--;
    update();
  };
  next.onclick = () => {
    if (index === 2) return dialog.close();
    index++;
    update();
  };
}

function choice(button, value, title, change) {
  const options = $('#' + button.id + '-options').content;
  function set(value) {
    button.value = String(value);
    button.textContent =
      Array.from(options.children).find((o) => o.value === button.value)?.textContent || value + ' Minuten';
    button.setAttribute('aria-label', title + ', ' + button.textContent);
  }
  set(value);
  button.onclick = () => {
    $('#choice-title').textContent = title;
    const choices = $('#choices');
    choices.replaceChildren(options.cloneNode(true));
    for (const option of choices.children) {
      option.setAttribute('aria-pressed', String(button.value === option.value));
      option.onclick = () => {
        set(option.value);
        $('#choice-dialog').close();
        change();
      };
    }
    showSheet('#choice-dialog');
    choices.querySelector('[aria-pressed=true]')?.focus();
  };
}

function chooseDate(button, change) {
  const R = HomeRecurrence;
  const first = R.dateFromKey(button.value);
  first.setUTCDate(1);
  $('#choice-title').textContent = 'Startdatum';
  const header = el('div', 'week-nav');
  const prev = el('button'),
    next = el('button'),
    month = el('strong');
  prev.textContent = '‹';
  next.textContent = '›';
  prev.setAttribute('aria-label', 'Vorheriger Monat');
  next.setAttribute('aria-label', 'Nächster Monat');
  month.setAttribute('aria-live', 'polite');
  header.append(prev, month, next);
  const grid = el('div', 'calendar');
  $('#choices').replaceChildren(header, grid);
  function paint() {
    month.textContent = first.toLocaleDateString('de-DE', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    });
    const start = R.keyFromDate(first);
    grid.replaceChildren();
    for (const day of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) {
      const label = el('span');
      label.textContent = day;
      grid.append(label);
    }
    for (let n = 0; n < 31; n++) {
      const key = R.addDaysKey(start, n);
      if (key.slice(0, 7) !== start.slice(0, 7)) break;
      const cell = el('button');
      if (!n) cell.style.gridColumnStart = R.weekdayIndexMonday0(start) + 1;
      cell.textContent = n + 1;
      cell.setAttribute('aria-label', R.formatGermanDate(key));
      cell.setAttribute('aria-pressed', String(key === button.value));
      cell.onclick = () => {
        button.value = key;
        button.textContent = R.formatGermanDate(key);
        $('#choice-dialog').close();
        change();
      };
      grid.append(cell);
    }
  }
  prev.onclick = () => {
    first.setUTCMonth(first.getUTCMonth() - 1);
    paint();
  };
  next.onclick = () => {
    first.setUTCMonth(first.getUTCMonth() + 1);
    paint();
  };
  paint();
  showSheet('#choice-dialog');
  grid.querySelector('[aria-pressed=true]')?.focus();
}

function openTaskModal(task = null) {
  const R = HomeRecurrence;
  const form = $('#task-form');
  const title = $('#task-title');
  const duration = $('#task-duration');
  const repeat = $('#task-repeat');
  const start = $('#task-start-date');
  const every = $('#task-custom-every');
  const unit = $('#task-custom-unit');
  const monthday = $('#task-monthday');
  const days = Array.from(form.querySelectorAll('.weekday-chip'));
  let r;
  try {
    r = R.normalizeRepeatConfig(task?.repeat);
  } catch {
    r = { kind: 'none' };
  }
  const today = todayKey();
  const selected = () => days.filter((day) => day.getAttribute('aria-pressed') === 'true');
  const single = () => ['weekly', 'biweekly'].includes(repeat.value);
  const preset = { 1: 'monthly', 3: 'quarterly', 6: 'halfyear', 12: 'yearly' };
  let mode = r.kind || 'none';
  if (mode === 'monthly') mode = preset[r.intervalMonths] || 'custom';
  if (mode === 'weekly') {
    mode =
      r.intervalWeeks === 1
        ? r.daysOfWeek.length > 1
          ? 'multi_week'
          : 'weekly'
        : r.intervalWeeks === 2 && r.daysOfWeek.length === 1
          ? 'biweekly'
          : 'custom';
  }
  $('#task-modal-title').textContent = task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe';
  title.value = task?.title || '';
  start.value = r.startDate || today;
  start.textContent = R.formatGermanDate(start.value);
  monthday.value = r.dayOfMonth || Math.min(28, Number(start.value.slice(-2)));
  every.value = r.every || r.intervalWeeks || r.intervalMonths || 1;
  choice(duration, task?.duration || 30, 'Dauer', preview);
  choice(repeat, mode, 'Wiederholung', update);
  choice(
    unit,
    r.unit || (r.kind === 'weekly' ? 'week' : r.kind === 'monthly' ? 'month' : 'day'),
    'Einheit',
    update
  );
  start.onclick = () =>
    chooseDate(start, () => {
      if (!task) monthday.value = Math.min(28, Number(start.value.slice(-2)));
      preview();
    });
  const remove = $('#task-delete');
  remove.hidden = !task;
  remove.onclick = async () => {
    if (await deleteTask(task.id)) $('#modal-backdrop').close();
  };
  days.forEach((day, i) => {
    day.setAttribute('aria-pressed', String(!!r.daysOfWeek?.includes(i)));
    day.onclick = () => {
      const wasSelected = day.getAttribute('aria-pressed') === 'true';
      if (single()) days.forEach((b) => b.setAttribute('aria-pressed', 'false'));
      day.setAttribute('aria-pressed', String(single() || !wasSelected));
      preview();
    };
  });

  function clearErrors() {
    form.querySelectorAll('[aria-invalid]').forEach((node) => {
      node.removeAttribute('aria-invalid');
      node.removeAttribute('aria-errormessage');
    });
    form.querySelector('.input-error-message')?.remove();
  }
  function error(field, message) {
    clearErrors();
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', 'task-error');
    const text = el('div', 'input-error-message');
    text.id = 'task-error';
    text.setAttribute('role', 'alert');
    text.textContent = message;
    field.closest('.input-group').append(text);
    field.focus();
  }
  function build() {
    const kind = repeat.value;
    const daysOfWeek = selected().map((day) => Number(day.dataset.dow));
    if (kind === 'multi_week' && daysOfWeek.length < 2) throw Error('Wähle mindestens zwei Tage.');
    const config = {
      kind,
      startDate: start.value,
      time: r.time || null,
      dayOfMonth: monthday.value,
      daysOfWeek
    };
    if (single() || kind === 'multi_week')
      Object.assign(config, { kind: 'weekly', intervalWeeks: kind === 'biweekly' ? 2 : 1 });
    if (kind === 'custom') Object.assign(config, { unit: unit.value, every: every.value });
    const normalized = R.normalizeRepeatConfig(config);
    const lastCompletedDue = JSON.stringify(normalized) === JSON.stringify(r) ? task?.lastCompletedDue : null;
    return R.ensureTaskNextDue({ repeat: normalized, lastCompletedDue: lastCompletedDue || null }, today);
  }
  function preview() {
    clearErrors();
    if (repeat.value === 'none') return;
    try {
      const { nextDue, repeat } = build();
      $('#repeat-preview').textContent = R.formatGermanDateTime(nextDue, repeat.time);
    } catch (e) {
      $('#repeat-preview').textContent = e.message;
    }
  }
  function update() {
    const sheet = $('#modal-backdrop');
    const oldTop = sheet.getBoundingClientRect().top;
    const mode = repeat.value;
    const custom = mode === 'custom';
    $('#repeat-start-group').hidden = $('#repeat-preview-group').hidden = mode === 'none';
    $('#repeat-custom-group').hidden = !custom;
    $('#repeat-weekdays-group').hidden = !(
      single() ||
      mode === 'multi_week' ||
      (custom && unit.value === 'week')
    );
    $('#repeat-weekdays-help').hidden = mode !== 'multi_week';
    $('#repeat-monthday-group').hidden = !(
      Object.values(preset).includes(mode) ||
      (custom && unit.value === 'month')
    );
    if (single()) {
      const active = selected()[0] || days[R.weekdayIndexMonday0(start.value)];
      days.forEach((day) => day.setAttribute('aria-pressed', String(day === active)));
    }
    preview();
    if (sheet.open && !reduceMotion()) {
      const delta = oldTop - sheet.getBoundingClientRect().top;
      if (delta)
        sheet.animate([{ transform: 'translateY(' + delta + 'px)' }, { transform: 'none' }], {
          duration: 280,
          easing: 'cubic-bezier(.16,1,.3,1)'
        });
    }
  }
  every.oninput = monthday.oninput = preview;
  title.oninput = clearErrors;
  update();
  const submit = form.querySelector('[type=submit]');
  submit.disabled = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = title.value.trim();
    if (!name) return error(title, 'Gib deiner Aufgabe einen Titel.');
    let schedule;
    try {
      schedule = build();
    } catch (e) {
      const field =
        !$('#repeat-custom-group').hidden &&
        (!/^\d+$/.test(every.value) || +every.value < 1 || +every.value > 365)
          ? every
          : !$('#repeat-monthday-group').hidden
            ? monthday
            : days[0];
      return error(field, e.message);
    }
    submit.disabled = true;
    try {
      const entry = { ...task, ...schedule, title: name, duration: Number(duration.value) };
      delete entry.repeatError;
      await HomeScheduler.editTasks((store) => (task ? store.put(entry) : store.add(entry)));
      $('#modal-backdrop').close();
      await refreshTab();
    } catch (e) {
      error(title, 'Speichern fehlgeschlagen. ' + e.message);
    } finally {
      submit.disabled = false;
    }
  };
  showSheet('#modal-backdrop');
  title.focus();
}
