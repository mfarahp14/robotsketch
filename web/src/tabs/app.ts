import type { Player } from "../player";
import type { Change, Doc, Session } from "../session";
import type { Viewer } from "../viewer";

/** What the tabs share. Each tab draws its own panel, and calls these when people do things. */
export interface App {
  session: Session;
  player: Player;
  /** Null in a browser without 3D graphics. */
  viewer: Viewer | null;
  /** Brings everything on screen in line with a change to the session. */
  follow(change: Change | null): void;
  /** Edits the document, and follows. */
  change(edit: (d: Doc) => void): void;
  /** Shows the robot where the player has it, after moving it. */
  moved(): void;
  /** Draws the open tab again, soon. */
  render(): void;
  /** Starts the next drawing from the top of the panel. */
  toTop(): void;
}
