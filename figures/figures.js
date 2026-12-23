/** Elements the script reads and updates. */
const ui = {
	form: document.querySelector('.prompt-form'),
	prompt: document.getElementById('prompt'),
	send: document.querySelector('.send'),
	canvas: document.querySelector('.canvas'),
	exchanges: document.querySelector('.exchanges'),
	welcome: document.querySelector('.welcome'),
	newConversation: document.querySelector('.new-conversation'),
	examples: document.querySelector('.examples'),
	exampleList: document.querySelector('.example-list'),
	leftPanel: document.querySelector('.left-panel'),
	rightPanel: document.querySelector('.right-panel'),
	menu: document.querySelector('.menu'),
	drawerClose: document.querySelector('.drawer-close'),
	backdrop: document.querySelector('.backdrop'),
};

/** Endpoint that answers a prompt. */
const CHAT_URL = '/api/chat';

/** Header that carries the access code, and the status the server answers when it is missing or wrong. */
const ACCESS_CODE_HEADER = 'X-Access-Code';
const ACCESS_DENIED_STATUS = 401;

/** Where the browser remembers the access code, so it is asked for only once. */
const ACCESS_CODE_KEY = 'figures.accessCode';

/** Endpoint that lists saved examples; append /<id> for one example's answer. */
const EXAMPLES_URL = '/api/examples';

/** Class on the canvas once the first exchange exists: it moves the prompt to the bottom. */
const STARTED_CLASS = 'is-started';

/** Values of each output's data-state attribute; figures.css styles each one. */
const OUTPUT_STATE = { busy: 'busy', reply: 'reply', error: 'error', report: 'report' };

/** Text the page shows in an answer. */
const MESSAGES = {
	thinking: 'Thinking…',
	loadingExample: 'Loading example…',
	unreachable: 'Error: could not reach the server.',
	serverError: (error) => `Error: ${error}`,
	badStatus: (status) => `Error: the server answered with status ${status}.`,
	planOnly: 'This is the plan only. Analysis and figures are not produced yet.',
	askAccessCode: 'Enter the access code to send prompts:',
	retryAccessCode: 'That access code did not work. Enter the access code:',
};

/** Matches any letter or digit in any script: the prompt needs one before it can be sent. */
const HAS_WORD = /[\p{L}\p{N}]/u;

/** keyCode Safari reports while an input method is composing, instead of setting isComposing. */
const IME_COMPOSING_KEYCODE = 229;

/** Matches devices with only touch input, where Enter should add a new line. */
const touchOnly = window.matchMedia('(hover: none) and (pointer: coarse)');

/** Display names of the figure kinds the agent can plan. */
const FIGURE_LABELS = { table: 'Table', chart: 'Chart', map: 'Map', diagram: 'Diagram' };

/** Label for a figure kind the page does not know. */
const UNKNOWN_FIGURE_LABEL = 'Figure';

/** Title used when a report arrives without one. */
const DEFAULT_REPORT_TITLE = 'Report';

/** Headings of the prologue's sections. */
const PROLOGUE_HEADINGS = {
	steps: "What I'll do",
	figures: 'Planned figures',
	assumptions: 'Assumptions',
	sources: 'Likely sources',
};

/** Separator between source names in the prologue. */
const SOURCE_SEPARATOR = ' · ';

/** Matches screens where the left panel is a drawer; the 800px must match figures.css. */
const narrowScreen = window.matchMedia('(width <= 800px)');

/** Class on the body while the drawer is open. */
const DRAWER_OPEN_CLASS = 'is-drawer-open';

// ---------------------------------------------------------------------------
// Prompt input
// ---------------------------------------------------------------------------

/**
 * Shows the send button only once the prompt contains a word, so blank or
 * punctuation-only prompts cannot be sent.
 * @returns {void}
 */
const updateSendVisibility = () => {
	ui.send.hidden = !HAS_WORD.test(ui.prompt.value);
};

/**
 * Sends on Enter; Shift+Enter, and Enter on touch-only devices, add a new line.
 * @param {KeyboardEvent} event - keydown on the prompt.
 * @returns {void}
 */
const handlePromptKeydown = (event) => {
	if (event.key !== 'Enter' || event.shiftKey || touchOnly.matches) return;
	// Enter here confirms a character choice in a Japanese, Chinese or Korean input method.
	if (event.isComposing || event.keyCode === IME_COMPOSING_KEYCODE) return;
	event.preventDefault();
	if (!ui.send.hidden && !ui.send.disabled && !event.repeat) ui.form.requestSubmit(ui.send);
};

/**
 * Sizes the prompt to its content, for browsers without CSS field-sizing.
 * The height is reset to auto first so scrollHeight measures the content, not the old height.
 * @returns {void}
 */
const fitPromptHeight = () => {
	ui.prompt.style.setProperty('--prompt-height', 'auto');
	const borders = ui.prompt.offsetHeight - ui.prompt.clientHeight;
	ui.prompt.style.setProperty('--prompt-height', `${ui.prompt.scrollHeight + borders}px`);
};

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/**
 * Replaces an exchange's output with text or nodes and sets its state for styling.
 * Strings become text nodes, never markup: replies are not trusted HTML.
 * @param {HTMLElement} output - the exchange's output element.
 * @param {string} state - one of OUTPUT_STATE.
 * @param {string|Node} content - what to show.
 * @returns {void}
 */
const setOutput = (output, state, content) => {
	output.replaceChildren(content);
	output.dataset.state = state;
};

/**
 * Creates an element with an optional class, text and children.
 * @param {string} tag - element name.
 * @param {string|null} className - class to set, or null for none.
 * @param {string|null} text - text content, or null for none.
 * @param {...Node} children - nodes appended after the text.
 * @returns {HTMLElement}
 */
const el = (tag, className, text, ...children) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	node.append(...children);
	return node;
};

/**
 * Turns a possibly missing value from the server into display text.
 * @param {*} value - any JSON value.
 * @returns {string} the value as a string, or '' for null and undefined.
 */
const displayText = (value) => String(value ?? '');

/**
 * Keeps the items of a server-supplied array that pass a check, so a malformed
 * report renders what it can instead of throwing.
 * @param {*} value - expected to be an array.
 * @param {(item: *) => boolean} keep - check for each item.
 * @returns {Array} the kept items, or [] when value is not an array.
 */
const itemsOf = (value, keep) => (Array.isArray(value) ? value.filter(keep) : []);

/** @param {*} item @returns {boolean} whether item is a string. */
const isString = (item) => typeof item === 'string';

/** @param {*} item @returns {boolean} whether item is a non-null object. */
const isObject = (item) => Boolean(item) && typeof item === 'object';

// ---------------------------------------------------------------------------
// Report prologue
// ---------------------------------------------------------------------------

/**
 * Wraps prologue content in a titled section.
 * @param {string} heading - section title.
 * @param {...Node} content - section body.
 * @returns {HTMLElement}
 */
const section = (heading, ...content) => el('section', 'prologue-section', null, el('h3', 'section-label', heading), ...content);

/**
 * @param {string[]} steps - the agent's planned steps.
 * @returns {HTMLElement} a numbered list of the steps.
 */
const renderSteps = (steps) => section(PROLOGUE_HEADINGS.steps,
	el('ol', 'prologue-steps', null, ...steps.map((step) => el('li', null, step))));

/**
 * @param {{kind: string, purpose: string}[]} figures - the planned figures.
 * @returns {HTMLElement} one card per figure, labeled with its kind.
 */
const renderFigures = (figures) => section(PROLOGUE_HEADINGS.figures,
	el('ul', 'prologue-figures', null, ...figures.map((figure) => el('li', 'figure-card', null,
		el('span', 'figure-kind', FIGURE_LABELS[figure.kind] ?? UNKNOWN_FIGURE_LABEL),
		el('span', 'figure-purpose', displayText(figure.purpose)),
	))));

/**
 * @param {{about: string, assumption: string, reason: string}[]} assumptions - choices the agent made.
 * @returns {HTMLElement} a description list of each assumption and its reason.
 */
const renderAssumptions = (assumptions) => section(PROLOGUE_HEADINGS.assumptions,
	el('dl', 'prologue-assumptions', null, ...assumptions.map((item) => el('div', 'assumption', null,
		el('dt', null, displayText(item.about)),
		el('dd', 'assumption-value', displayText(item.assumption)),
		el('dd', 'assumption-reason', displayText(item.reason)),
	))));

/**
 * @param {string[]} sources - names of data sources.
 * @returns {HTMLElement} the sources on one line.
 */
const renderSources = (sources) => section(PROLOGUE_HEADINGS.sources,
	el('p', 'prologue-sources', sources.join(SOURCE_SEPARATOR)));

/**
 * Builds the prologue: what the agent will do and what it assumed.
 * Sections with no items are left out.
 * @param {object} prologue - report.prologue from the server.
 * @returns {HTMLElement}
 */
const renderPrologue = (prologue) => {
	const article = el('article', 'prologue', null, el('h2', 'prologue-title', displayText(prologue.title ?? DEFAULT_REPORT_TITLE)));
	if (prologue.restatement) article.append(el('p', 'prologue-restatement', displayText(prologue.restatement)));

	const parts = [
		[itemsOf(prologue.approach, isString), renderSteps],
		[itemsOf(prologue.figures, isObject), renderFigures],
		[itemsOf(prologue.assumptions, isObject), renderAssumptions],
		[itemsOf(prologue.likely_sources, isString), renderSources],
	];
	for (const [items, render] of parts) {
		if (items.length) article.append(render(items));
	}

	article.append(el('p', 'prologue-note', MESSAGES.planOnly));
	return article;
};

// ---------------------------------------------------------------------------
// Sending a prompt
// ---------------------------------------------------------------------------

/**
 * Reads or saves the remembered access code. Storage can be unavailable (for
 * example in some private windows); the code is then asked for each time.
 * @param {string} [code] - when given, the code to save.
 * @returns {string} the remembered code, or ''.
 */
const accessCode = (code) => {
	try {
		if (code !== undefined) localStorage.setItem(ACCESS_CODE_KEY, code);
		return localStorage.getItem(ACCESS_CODE_KEY) ?? '';
	} catch {
		return code ?? '';
	}
};

/**
 * Posts the prompt once, with the access code if there is one.
 * @param {string} prompt - trimmed prompt text.
 * @param {string} code - access code, or ''.
 * @returns {Promise<Response>}
 * @throws {TypeError} when the server cannot be reached.
 */
const sendPrompt = (prompt, code) => fetch(CHAT_URL, {
	method: 'POST',
	headers: { 'Content-Type': 'application/json', ...(code && { [ACCESS_CODE_HEADER]: code }) },
	body: JSON.stringify({ prompt }),
});

/**
 * Posts the prompt to the server. If the server needs an access code, asks for
 * one and sends the prompt again; cancelling leaves the server's message as the answer.
 * @param {string} prompt - trimmed prompt text.
 * @returns {Promise<Response>}
 * @throws {TypeError} when the server cannot be reached.
 */
const postPrompt = async (prompt) => {
	const saved = accessCode();
	const response = await sendPrompt(prompt, saved);
	if (response.status !== ACCESS_DENIED_STATUS) return response;
	const entered = window.prompt(saved ? MESSAGES.retryAccessCode : MESSAGES.askAccessCode)?.trim();
	if (!entered) return response;
	return sendPrompt(prompt, accessCode(entered));
};

/**
 * Reads a JSON body, tolerating responses that are not JSON (for example a proxy error page).
 * @param {Response} response
 * @returns {Promise<*>} the parsed body, or null.
 */
const readJson = async (response) => {
	try {
		return await response.json();
	} catch {
		return null;
	}
};

/**
 * Shows the server's answer: a report, a text reply, or the best error message available.
 * @param {HTMLElement} output - the exchange's output element.
 * @param {Response} response
 * @param {*} data - parsed body, or null.
 * @returns {void}
 */
const showAnswer = (output, response, data) => {
	if (response.ok && data?.type === 'report' && isObject(data.report?.prologue)) {
		setOutput(output, OUTPUT_STATE.report, renderPrologue(data.report.prologue));
	} else if (response.ok && isString(data?.text)) {
		setOutput(output, OUTPUT_STATE.reply, data.text);
	} else if (isString(data?.error)) {
		setOutput(output, OUTPUT_STATE.error, MESSAGES.serverError(data.error));
	} else {
		setOutput(output, OUTPUT_STATE.error, MESSAGES.badStatus(response.status));
	}
};

// ---------------------------------------------------------------------------
// Thread: each prompt and its answer, oldest first
// ---------------------------------------------------------------------------

/**
 * Switches the page between its two layouts: before the first prompt (welcome
 * header, centered prompt box) and after it (thread, prompt bar at the bottom,
 * New conversation button).
 * @param {boolean} started - whether the thread has exchanges.
 * @returns {void}
 */
const setStarted = (started) => {
	ui.welcome.hidden = started;
	ui.canvas.classList.toggle(STARTED_CLASS, started);
	ui.newConversation.hidden = !started;
};

/**
 * Scrolls the thread so an exchange's prompt is at the top and its answer reads from the start.
 * Called again once the answer arrives: while it is only a busy message the
 * thread may be too short to scroll that far.
 * @param {HTMLElement} output - the exchange's output element.
 * @returns {void}
 */
const revealExchange = (output) => {
	output.parentElement.scrollIntoView({ block: 'start' });
};

/**
 * Adds an exchange (the prompt in a bubble, its answer below) to the end of the thread.
 * The first exchange hides the welcome header and moves the prompt box to the bottom.
 * @param {string} prompt - the prompt as sent.
 * @param {string} busyMessage - shown in the output until the answer arrives.
 * @returns {HTMLElement} the output element for the answer.
 */
const startExchange = (prompt, busyMessage) => {
	const output = el('div', 'output');
	// Fill the output before scrolling to it, so the scroll accounts for its full height.
	setOutput(output, OUTPUT_STATE.busy, busyMessage);
	const exchange = el('section', 'exchange', null, el('p', 'prompt-bubble', prompt), output);
	setStarted(true);
	ui.exchanges.append(exchange);
	revealExchange(output);
	return output;
};

/**
 * Replaces the prompt box's text, firing input so the send button and height update
 * (setting value alone fires no event).
 * @param {string} value - new prompt text.
 * @returns {void}
 */
const setPromptText = (value) => {
	ui.prompt.value = value;
	ui.prompt.dispatchEvent(new Event('input'));
};

/**
 * Whether a request is running. The disabled send button doubles as the flag,
 * so Enter, clicks on send and clicks on examples all respect it.
 * @returns {boolean}
 */
const isBusy = () => ui.send.disabled;

/**
 * Marks a request as running or finished. Meanwhile the prompt box is read-only
 * and both buttons are disabled: a second request would race the first, and
 * clearing the thread would orphan its answer.
 * @param {boolean} busy - whether a request is running.
 * @returns {void}
 */
const setBusy = (busy) => {
	ui.prompt.readOnly = busy;
	ui.send.disabled = busy;
	ui.newConversation.disabled = busy;
};

/**
 * Adds an exchange for the prompt and fills it with the answer to one request.
 * @param {string} prompt - text shown in the prompt bubble.
 * @param {string} busyMessage - text shown while waiting.
 * @param {() => Promise<Response>} request - starts the fetch.
 * @returns {Promise<void>}
 */
const runRequest = async (prompt, busyMessage, request) => {
	const output = startExchange(prompt, busyMessage);
	setBusy(true);
	try {
		let response;
		try {
			response = await request();
		} catch {
			setOutput(output, OUTPUT_STATE.error, MESSAGES.unreachable);
			return;
		}
		showAnswer(output, response, await readJson(response));
	} finally {
		setBusy(false);
		revealExchange(output);
	}
};

/**
 * Starts over: clears the thread, brings back the welcome header and the centered
 * prompt box, and empties the prompt box with the cursor in it.
 * @returns {void}
 */
const handleNewConversation = () => {
	if (isBusy()) return;
	ui.exchanges.replaceChildren();
	// Hiding the New conversation button drops its focus, so focus moves below to where the user types next.
	setStarted(false);
	setPromptText('');
	ui.prompt.focus();
};

/**
 * Sends the typed prompt to the agent and clears the box: the prompt now shows in its bubble.
 * @param {SubmitEvent} event
 * @returns {Promise<void>}
 */
const handleSubmit = async (event) => {
	event.preventDefault();
	if (isBusy()) return;
	const prompt = ui.prompt.value.trim();
	if (!prompt) return;
	setPromptText('');
	await runRequest(prompt, MESSAGES.thinking, () => postPrompt(prompt));
};

// ---------------------------------------------------------------------------
// Saved examples: real answers captured earlier, replayed without calling the model
// ---------------------------------------------------------------------------

/**
 * @param {{id: string, prompt: string}} example - an entry from the examples list.
 * @returns {HTMLLIElement} a list item holding a button that loads the example.
 */
const renderExample = (example) => {
	const button = el('button', 'example', example.prompt);
	button.type = 'button';
	button.dataset.exampleId = example.id;
	return el('li', 'example-item', null, button);
};

/**
 * Fills the examples list in the left panel. The list stays hidden when there
 * are no examples or the server cannot list them: it is a convenience, not an error.
 * @returns {Promise<void>}
 */
const loadExampleList = async () => {
	let data;
	try {
		const response = await fetch(EXAMPLES_URL);
		if (!response.ok) return;
		data = await readJson(response);
	} catch {
		return;
	}
	const examples = itemsOf(data?.examples, (item) => isObject(item) && isString(item.id) && isString(item.prompt));
	if (!examples.length) return;
	ui.exampleList.replaceChildren(...examples.map(renderExample));
	ui.examples.hidden = false;
};

// ---------------------------------------------------------------------------
// Drawer: the left panel on small screens
// ---------------------------------------------------------------------------

/**
 * Opens or closes the drawer. While it is open the rest of the page is inert,
 * so keyboard and screen-reader users stay inside the drawer.
 * @param {boolean} open - whether the drawer should be open.
 * @returns {void}
 */
const setDrawerOpen = (open) => {
	document.body.classList.toggle(DRAWER_OPEN_CLASS, open);
	ui.menu.setAttribute('aria-expanded', String(open));
	ui.canvas.inert = open;
	ui.rightPanel.inert = open;
};

/**
 * Opens the drawer and moves focus into it.
 * @returns {void}
 */
const openDrawer = () => {
	setDrawerOpen(true);
	ui.drawerClose.focus();
};

/**
 * Closes the drawer. Focus inside it would be lost once it hides, so it goes
 * back to the menu button that opened it.
 * @returns {void}
 */
const closeDrawer = () => {
	const hadFocus = ui.leftPanel.contains(document.activeElement);
	setDrawerOpen(false);
	if (hadFocus) ui.menu.focus();
};

/**
 * Closes the open drawer on Escape.
 * @param {KeyboardEvent} event - keydown anywhere on the page.
 * @returns {void}
 */
const handleDrawerKeydown = (event) => {
	if (event.key === 'Escape' && document.body.classList.contains(DRAWER_OPEN_CLASS)) closeDrawer();
};

/**
 * Closes the drawer when the window widens past the breakpoint, where the left
 * panel is a column again and an inert canvas would block the page.
 * @returns {void}
 */
const handleScreenChange = () => {
	if (!narrowScreen.matches) setDrawerOpen(false);
};

/**
 * Adds a clicked example to the thread with its saved answer. The prompt box is
 * left alone so a half-typed prompt survives. On small screens the drawer
 * closes so the answer is visible.
 * @param {MouseEvent} event - click anywhere in the examples list.
 * @returns {void}
 */
const handleExampleClick = (event) => {
	const button = event.target.closest('.example');
	if (!button || isBusy()) return;
	if (narrowScreen.matches) closeDrawer();
	runRequest(button.textContent, MESSAGES.loadingExample,
		() => fetch(`${EXAMPLES_URL}/${encodeURIComponent(button.dataset.exampleId)}`));
};

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

ui.prompt.addEventListener('input', updateSendVisibility);
ui.prompt.addEventListener('keydown', handlePromptKeydown);
ui.form.addEventListener('submit', handleSubmit);
ui.exampleList.addEventListener('click', handleExampleClick);
ui.newConversation.addEventListener('click', handleNewConversation);
ui.menu.addEventListener('click', openDrawer);
ui.drawerClose.addEventListener('click', closeDrawer);
ui.backdrop.addEventListener('click', closeDrawer);
document.addEventListener('keydown', handleDrawerKeydown);
narrowScreen.addEventListener('change', handleScreenChange);
updateSendVisibility();
loadExampleList();

if (!CSS.supports('field-sizing', 'content')) {
	ui.prompt.addEventListener('input', fitPromptHeight);
	window.addEventListener('resize', fitPromptHeight);
	fitPromptHeight();
}
