/** One gate check: a name (the `it` title) and a check that throws an error with the reason. */
export interface GateCheck {
  readonly name: string;
  readonly run: () => void;
}
