export function bindClickWithoutEvent(button, action) {
  button.addEventListener("click", () => action());
}

export async function runFormSubmission(event, button, action) {
  event.preventDefault();
  button.disabled = true;
  try {
    return await action();
  } finally {
    button.disabled = false;
  }
}

export function bindFormSubmission(form, action) {
  const button = form.querySelector('[type="submit"]');
  const listener = event => runFormSubmission(event, button, () => action(event));
  form.addEventListener("submit", listener);
  return listener;
}
