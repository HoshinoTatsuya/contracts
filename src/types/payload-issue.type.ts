/** A payload parse issue: the path to the field (`meta.httpCode`, `items.2`) and the text. */
export interface PayloadIssue {
  readonly path: string;
  readonly message: string;
}
