import { fireEvent, screen } from '@testing-library/react';

export const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

/** The help or error of a field, the way a screen reader finds it. */
export function noteOf(label: string) {
  return document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent;
}

/** Types a value into each field, by its label, and presses the button. */
export function sendForm(values: Record<string, string>, button: string) {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(field(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: button }));
}

export const refuse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });
