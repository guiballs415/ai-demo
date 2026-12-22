const promptForm = document.querySelector('.prompt-form');
const promptField = document.getElementById('prompt');
const sendButton = promptForm.querySelector('.send');
const output = document.getElementById('output');

// Show the send button once the prompt contains at least one word.
const updateSend = () => {
	sendButton.hidden = !/[\p{L}\p{N}]/u.test(promptField.value);
};
promptField.addEventListener('input', updateSend);
updateSend();

// Enter sends and Shift+Enter adds a new line. On touch devices Enter adds a new line.
const touchOnly = window.matchMedia('(hover: none) and (pointer: coarse)');
promptField.addEventListener('keydown', (event) => {
	if (event.key !== 'Enter' || event.shiftKey || touchOnly.matches) return;
	// Enter is confirming a character choice (Japanese, Chinese, Korean input).
	// Safari reports this as keyCode 229 rather than isComposing.
	if (event.isComposing || event.keyCode === 229) return;
	event.preventDefault();
	if (!sendButton.hidden && !sendButton.disabled && !event.repeat) promptForm.requestSubmit(sendButton);
});

// Show text in the output area. textContent, never innerHTML: replies are not trusted markup.
const show = (text, state) => {
	output.textContent = text;
	output.dataset.state = state;
};

// Build an element whose text is set with textContent. Children are appended in order.
const el = (tag, className, text, ...children) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	node.append(...children);
	return node;
};

const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
const objects = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []);

const FIGURE_LABELS = { table: 'Table', chart: 'Chart', map: 'Map', diagram: 'Diagram' };

const section = (heading, ...content) => el('section', 'prologue-section', null, el('h3', null, heading), ...content);

const renderPrologue = (prologue) => {
	const article = el('article', 'prologue');
	article.append(el('h2', 'prologue-title', String(prologue.title ?? 'Report')));
	if (prologue.restatement) article.append(el('p', 'prologue-restatement', String(prologue.restatement)));

	const steps = strings(prologue.approach);
	if (steps.length) {
		article.append(section("What I'll do", el('ol', 'prologue-steps', null, ...steps.map((step) => el('li', null, step)))));
	}

	const figures = objects(prologue.figures);
	if (figures.length) {
		article.append(section('Planned figures', el('ul', 'prologue-figures', null, ...figures.map((figure) => {
			const kind = FIGURE_LABELS[figure.kind] ?? 'Figure';
			const card = el('li', 'figure-card', null, el('span', 'figure-kind', kind), el('span', 'figure-purpose', String(figure.purpose ?? '')));
			card.dataset.kind = FIGURE_LABELS[figure.kind] ? figure.kind : 'other';
			return card;
		}))));
	}

	const assumptions = objects(prologue.assumptions);
	if (assumptions.length) {
		article.append(section('Assumptions', el('dl', 'prologue-assumptions', null, ...assumptions.map((item) => el('div', 'assumption', null,
			el('dt', null, String(item.about ?? '')),
			el('dd', 'assumption-value', String(item.assumption ?? '')),
			el('dd', 'assumption-reason', String(item.reason ?? '')),
		)))));
	}

	const sources = strings(prologue.likely_sources);
	if (sources.length) article.append(section('Likely sources', el('p', 'prologue-sources', sources.join(' · '))));

	article.append(el('p', 'prologue-note', 'This is the plan only. Analysis and figures are not produced yet.'));
	return article;
};

const showReport = (report) => {
	output.replaceChildren(renderPrologue(report.prologue));
	output.dataset.state = 'report';
};

promptForm.addEventListener('submit', async (event) => {
	event.preventDefault();
	if (sendButton.disabled) return;
	const prompt = promptField.value.trim();
	if (!prompt) return;

	sendButton.disabled = true;
	show('Thinking…', 'busy');
	try {
		let response;
		try {
			response = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ prompt }),
			});
		} catch {
			show('Error: could not reach the server.', 'error');
			return;
		}

		let data = null;
		try {
			data = await response.json();
		} catch {
			// Not JSON, for example a proxy error page. Handled below.
		}

		if (response.ok && data?.type === 'report' && data.report?.prologue && typeof data.report.prologue === 'object') {
			showReport(data.report);
		} else if (response.ok && data && typeof data.text === 'string') {
			show(data.text, 'reply');
		} else if (data && typeof data.error === 'string') {
			show(`Error: ${data.error}`, 'error');
		} else {
			show(`Error: the server answered with status ${response.status}.`, 'error');
		}
	} finally {
		sendButton.disabled = false;
	}
});

// Grow the prompt with its content in browsers without CSS field-sizing.
if (!CSS.supports('field-sizing', 'content')) {
	const fit = () => {
		promptField.style.setProperty('--prompt-height', 'auto');
		const borders = promptField.offsetHeight - promptField.clientHeight;
		promptField.style.setProperty('--prompt-height', `${promptField.scrollHeight + borders}px`);
	};
	promptField.addEventListener('input', fit);
	window.addEventListener('resize', fit);
	fit();
}
