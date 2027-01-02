import type { Player } from "../player";
import type { Change, Doc, Session } from "../session";
import type { Viewer } from "../viewer";

/** What the tabs share. Each tab draws its own panel, and calls these when people do things. */
export interface App {
  /** The person's own robot and program, which a lesson never changes. */
  session: Session;
  player: Player;
  /** Null in a browser without 3D graphics. */
  viewer: Viewer | null;
  /** Brings everything on screen in line with a change to the session. */
  follow(change: Change | null): void;
  /** Edits the document, and follows. */
  change(edit: (d: Doc) => void): void;
  /** Shows the robot where its player has it, after moving it. */
  moved(): void;
  /** Plays what's on the stage, from the start. */
  play(): void;
  /** Opens the lesson about a snippet, or with null closes the one that's open. */
  read(snippet: string | null): void;
  /** Draws the open tab again, soon. */
  render(): void;
  /** Starts the next drawing from the top of the panel. */
  toTop(): void;
}
