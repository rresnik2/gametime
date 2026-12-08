export type BirthDateInputProps = {
  label?: string;
  /** `YYYY-MM-DD`, or null when nothing is picked yet. */
  value: string | null;
  /** Called with a complete date, or null when the web selects are only partly filled. */
  onChange: (value: string | null) => void;
  /** Called when the user is done with the field (to show validation). */
  onBlur?: () => void;
  error?: string | null;
  hint?: string;
};
