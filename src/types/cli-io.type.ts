/** CLI input/output: the streams and the working directory (replaced in specs). */
export interface CliIo {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}
