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

		if (response.ok && data && typeof data.text === 'string') {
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
		promptField.style.height = 'auto';
		const borders = promptField.offsetHeight - promptField.clientHeight;
		promptField.style.height = `${promptField.scrollHeight + borders}px`;
	};
	promptField.addEventListener('input', fit);
	window.addEventListener('resize', fit);
	fit();
}
