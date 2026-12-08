'use strict';

(function () {
  const byId = (id) => document.getElementById(id);
  const questions = globalThis.EcoQuestions?.questions;
  const evaluate = globalThis.EcoRules?.evaluate;
  const sources = globalThis.EcoSources;
  if (!questions?.length || !evaluate || !sources) {
    byId('startup-error').hidden = false;
    return;
  }

  const storageKey = 'eco-fuel-checklist:team1:v1';
  const form = byId('checklist');
  const workflow = byId('workflow');
  const workspace = byId('workspace');
  const report = byId('report');
  const fields = ['area', 'variant', 'date', 'description'].map(byId);
  const bySourceId = new Map(sources.map((source) => [source.id, source]));
  const statusLabels = {
    attention: 'Фактор внимания',
    gap: 'Пробел в данных',
    clear: 'Признак не выявлен',
    context: 'Контекст доставки'
  };
  const resultGroups = [
    { status: 'attention', title: 'Факторы внимания', empty: 'По представленным ответам факторы внимания не отмечены.' },
    { status: 'gap', title: 'Пробелы в данных', empty: 'В оценочных ответах пробелы не отмечены.' },
    { status: 'clear', title: 'Признаки не выявлены', empty: 'В этой группе нет ответов.', note: 'Эти выводы относятся только к указанным условиям и предоставленным сведениям.' },
    { status: 'context', title: 'Контекст доставки' }
  ];

  let storageAvailable = true;
  let state = load();

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function blankAssessment() {
    return { answers: {}, meta: { area: '', variant: '', date: '', description: '' } };
  }

  function cleanAssessment(saved) {
    const assessment = blankAssessment();
    for (const question of questions) {
      const value = saved?.answers?.[question.id];
      if (question.options.some((option) => option.id === value)) {
        assessment.answers[question.id] = value;
      }
    }
    for (const field of fields) {
      const value = saved?.meta?.[field.name];
      if (typeof value !== 'string') continue;
      assessment.meta[field.name] = field.type === 'date'
        ? (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '')
        : value.slice(0, field.maxLength);
    }
    return assessment;
  }

  function firstUnanswered(assessment) {
    const index = questions.findIndex((question) => !assessment.answers[question.id]);
    return index < 0 ? questions.length : index;
  }

  function load() {
    let raw;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      storageAvailable = false;
    }
    let saved;
    try {
      saved = JSON.parse(raw);
    } catch {
      // A damaged draft can be replaced by a new assessment.
    }
    const current = cleanAssessment(saved?.current);
    const baseline = saved?.baseline ? cleanAssessment(saved.baseline) : null;
    const step = Number.isInteger(saved?.step) ? saved.step : 0;
    return {
      current,
      baseline: baseline && firstUnanswered(baseline) === questions.length ? baseline : null,
      step: Math.max(0, Math.min(step, firstUnanswered(current)))
    };
  }

  function updateStorageNote() {
    const note = byId('storage-note');
    note.textContent = storageAvailable
      ? 'Черновик хранится в этом браузере.'
      : 'Сохранение недоступно. Оставьте вкладку открытой до окончания оценки.';
  }

  function persist() {
    if (storageAvailable) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        storageAvailable = false;
      }
    }
    updateStorageNote();
  }

  function displayFields() {
    for (const field of fields) field.value = state.current.meta[field.name];
  }

  function clearFormError() {
    byId('form-error').hidden = true;
    byId('form-error').textContent = '';
    byId('answer-group')?.removeAttribute('aria-invalid');
  }

  function focusView(node) {
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'nearest' });
  }

  function openStep(index) {
    state.step = Math.max(0, Math.min(index, firstUnanswered(state.current)));
    persist();
    render(true);
  }

  function makeStepList() {
    const list = byId('step-list');
    const accessibleLimit = firstUnanswered(state.current);
    const steps = [...questions, { title: 'Итог и сравнение' }];
    list.replaceChildren(...steps.map((question, index) => {
      const current = state.step === index;
      const answered = Boolean(state.current.answers[question.id]);
      const item = element('li');
      const button = element('button', undefined, 'step-button');
      button.type = 'button';
      button.disabled = index > accessibleLimit;
      if (current) button.setAttribute('aria-current', 'step');
      if (answered) {
        button.dataset.answered = 'true';
        button.setAttribute('aria-label', `${index + 1}. ${question.title}. Ответ сохранён`);
      }
      const status = element('span', answered ? '✓' : '', 'step-status');
      status.setAttribute('aria-hidden', 'true');
      button.append(element('span', String(index + 1).padStart(2, '0'), 'step-number'),
        element('span', question.title, 'step-name'), status);
      button.addEventListener('click', () => openStep(index));
      item.append(button);
      return item;
    }));
  }

  function updateProgress() {
    const count = Object.keys(state.current.answers).length;
    byId('progress').max = questions.length;
    byId('progress').value = count;
    byId('progress-caption').textContent = `Ответы ${count} из ${questions.length}`;
  }

  function makeQuestion(question) {
    const position = state.step + 1;
    const kicker = element('p', `Вопрос ${position} из ${questions.length} · ${question.title}`, 'step-kicker');
    const group = element('fieldset', undefined, 'answer-group');
    group.id = 'answer-group';
    group.setAttribute('aria-describedby', 'question-help form-error');
    const legend = element('legend', undefined, 'question-title');
    const title = element('span', question.prompt);
    title.id = 'question-title';
    title.tabIndex = -1;
    legend.append(title);
    const help = element('p', question.help, 'question-help');
    help.id = 'question-help';

    const choices = element('div', undefined, 'choices');
    for (const option of question.options) {
      const label = element('label', undefined, 'choice');
      const input = element('input');
      input.type = 'radio';
      input.name = 'answer';
      input.value = option.id;
      input.checked = state.current.answers[question.id] === option.id;
      input.required = true;
      const copy = element('span', undefined, 'choice-copy');
      copy.append(element('strong', option.label));
      if (option.detail) copy.append(element('small', option.detail));
      label.append(input, copy);
      choices.append(label);
    }
    group.append(legend, help, choices);

    const reading = element('p', undefined, 'question-sources');
    const related = (question.sources || []).map((id) => bySourceId.get(id)).filter(Boolean);
    if (related.length) {
      reading.append('Материалы по вопросу: ');
      related.forEach((source, index) => {
        if (index) reading.append(' · ');
        reading.append(jumpToSource(`#source-${source.id}`, source.short || source.title));
      });
    } else {
      reading.append(jumpToSource('#sources', 'Методика и источники'));
    }
    byId('question').replaceChildren(kicker, group, reading);
    byId('back').disabled = state.step === 0;
    byId('next').textContent = position === questions.length ? 'Показать итог' : 'Далее';
  }

  function jumpToSource(href, label) {
    const link = element('a', label);
    link.href = href;
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const sourcePanel = byId('sources');
      sourcePanel.open = true;
      const target = href === '#sources' ? sourcePanel.querySelector('summary') : document.querySelector(href);
      if (!target) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    });
    return link;
  }

  function makeSources() {
    byId('source-list').replaceChildren(...sources.map((source) => {
      const item = element('li');
      item.id = `source-${source.id}`;
      item.tabIndex = -1;
      if (source.url) {
        const link = element('a', source.title);
        link.href = source.url;
        item.append(link);
      } else {
        item.append(element('strong', source.title));
      }
      item.append(element('p', source.description));
      return item;
    }));
  }

  function makeMetadata(meta) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date) ? meta.date.split('-').reverse().join('.') : '';
    const details = [
      ['Район', meta.area], ['Вариант', meta.variant], ['Дата оценки', date], ['Описание', meta.description]
    ].filter(([, value]) => value.trim());
    if (!details.length) return null;
    const list = element('dl', undefined, 'report-meta');
    for (const [label, value] of details) {
      const pair = element('div');
      pair.append(element('dt', label), element('dd', value));
      list.append(pair);
    }
    return list;
  }

  function makeSummary(items) {
    const summary = element('ul', undefined, 'summary-grid');
    for (const { status, title } of resultGroups.slice(0, 3)) {
      const card = element('li', undefined, `summary-card tone-${status}`);
      const count = items.filter((item) => item.status === status).length;
      card.append(element('strong', String(count)), element('span', title));
      summary.append(card);
    }
    return summary;
  }

  function makeWarnings(warnings) {
    if (!warnings.length) return null;
    const box = element('section', undefined, 'report-warning');
    const list = element('ul');
    for (const warning of warnings) list.append(element('li', warning));
    box.append(element('h3', 'Предупреждения и неопределённость'), list);
    return box;
  }

  function makeGroup(group, items) {
    const section = element('section', undefined, 'report-group');
    section.append(element('h3', group.title));
    if (group.note) section.append(element('p', group.note, 'report-group-note'));
    const matched = items.filter((item) => item.status === group.status);
    if (!matched.length) {
      section.append(element('p', group.empty, 'report-empty'));
      return section;
    }
    const list = element('ul', undefined, 'report-items');
    for (const item of matched) {
      const row = element('li', undefined, `report-item tone-${group.status}`);
      const number = questions.indexOf(item.question) + 1;
      const answer = element('p', item.answer?.label || 'Ответ отсутствует', 'report-answer');
      const recommendation = element('p', undefined, 'report-recommendation');
      recommendation.append(element('strong', 'Что проверить. '), item.recommendation);
      row.append(element('h4', `${number}. ${item.question.title}`), answer, recommendation);
      list.append(row);
    }
    section.append(list);
    return section;
  }

  function makeComparison(items) {
    const first = state.baseline.meta.variant.trim() || 'Первый вариант';
    const second = state.current.meta.variant.trim() || 'Второй вариант';
    const prior = evaluate(state.baseline.answers);
    const section = element('section', undefined, 'report-group comparison');
    const title = element('h3', 'Сопоставление вариантов');
    title.id = 'comparison-title';
    section.append(title, element('p', 'Сопоставьте варианты на сопоставимой основе: проверьте район, период и актуальность исходных сведений. Используйте различия для обсуждения с экспертом.'));
    const priorMeta = makeMetadata(state.baseline.meta);
    if (priorMeta) section.append(element('h4', 'Сведения о первом варианте'), priorMeta);
    const priorWarnings = makeWarnings(prior.warnings);
    if (priorWarnings) {
      priorWarnings.querySelector('h3').textContent = 'Предупреждения по первому варианту';
      section.append(priorWarnings);
    }
    const grid = element('div', undefined, 'comparison-wrap');
    grid.tabIndex = 0;
    grid.setAttribute('role', 'region');
    grid.setAttribute('aria-labelledby', title.id);
    const table = element('table', undefined, 'comparison-table');
    table.setAttribute('aria-labelledby', title.id);
    const head = table.createTHead().insertRow();
    for (const label of ['Тема', first, second]) {
      const cell = element('th', label);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = table.createTBody();
    for (const [index, item] of items.entries()) {
      const row = body.insertRow();
      const topic = element('th', item.question.title);
      topic.scope = 'row';
      row.append(topic);
      for (const variant of [prior.items[index], item]) {
        const cell = row.insertCell();
        cell.append(element('strong', statusLabels[variant.status]), element('span', variant.answer?.label || 'Ответ отсутствует'));
      }
    }
    grid.append(table);
    section.append(grid);
    return section;
  }

  function makeReport() {
    const result = evaluate(state.current.answers);
    const body = byId('report-content');
    body.replaceChildren();
    const metadata = makeMetadata(state.current.meta);
    if (metadata) body.append(metadata);
    body.append(makeSummary(result.items));
    body.append(element('p', 'Карточки показывают число ответов в каждой группе. Для подготовки решения сначала разберите отмеченные факторы и уточните недостающие сведения.', 'report-group-note'));
    const warnings = makeWarnings(result.warnings);
    if (warnings) body.append(warnings);
    for (const group of resultGroups) body.append(makeGroup(group, result.items));
    if (state.baseline) {
      body.append(makeComparison(result.items));
    } else {
      const comparison = element('section', undefined, 'report-group no-print');
      comparison.append(element('h3', 'Сравнение вариантов'), element('p', 'Если есть другая площадка, подход или период выгрузки, пройдите те же вопросы для второго варианта. Чек-лист сопоставит ответы по каждой теме.'));
      body.append(comparison);
    }
    byId('add-comparison').hidden = Boolean(state.baseline);
  }

  function render(moveFocus = false) {
    const showReport = state.step === questions.length;
    workflow.hidden = showReport;
    byId('sidebar').hidden = showReport;
    report.hidden = !showReport;
    workspace.classList.toggle('report-mode', showReport);
    clearFormError();
    updateProgress();
    if (showReport) {
      makeReport();
      if (moveFocus) focusView(byId('report-title'));
    } else {
      makeQuestion(questions[state.step]);
      makeStepList();
      if (moveFocus) focusView(byId('question-title'));
    }
  }

  function reset() {
    const hasData = state.baseline || Object.keys(state.current.answers).length || Object.values(state.current.meta).some(Boolean);
    if (hasData && !window.confirm('Удалить текущие ответы и начать новую оценку?')) return;
    state = { current: blankAssessment(), baseline: null, step: 0 };
    if (storageAvailable) {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        storageAvailable = false;
      }
    }
    byId('variant-details').open = false;
    displayFields();
    updateStorageNote();
    render(true);
  }

  form.addEventListener('change', (event) => {
    if (event.target.name !== 'answer') return;
    state.current.answers[questions[state.step].id] = event.target.value;
    clearFormError();
    persist();
    updateProgress();
    makeStepList();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.current.answers[questions[state.step].id]) {
      const error = byId('form-error');
      error.hidden = false;
      error.textContent = 'Выберите ответ. Если сведений недостаточно, отметьте «Неизвестно / нет данных».';
      byId('answer-group').setAttribute('aria-invalid', 'true');
      focusView(form.querySelector('input[name="answer"]'));
      return;
    }
    openStep(state.step + 1);
  });

  for (const field of fields) {
    field.addEventListener('input', () => {
      state.current.meta[field.name] = field.value;
      persist();
    });
  }

  byId('back').addEventListener('click', () => openStep(state.step - 1));
  byId('edit-report').addEventListener('click', () => openStep(0));
  byId('print-report').addEventListener('click', () => window.print());
  byId('reset-draft').addEventListener('click', reset);
  byId('reset-report').addEventListener('click', reset);
  byId('add-comparison').addEventListener('click', () => {
    state.baseline = state.current;
    state.current = blankAssessment();
    state.current.meta.area = state.baseline.meta.area;
    byId('variant-details').open = true;
    displayFields();
    openStep(0);
  });
  byId('header-sources').addEventListener('click', () => { byId('sources').open = true; });

  makeSources();
  if (window.location.hash.startsWith('#source')) byId('sources').open = true;
  displayFields();
  updateStorageNote();
  workspace.hidden = false;
  render();
})();
