import type { Player } from "../player";
import type { Change, Doc, Session } from "../session";
import type { Poses, Values } from "../snippets";
import type { TagSpot } from "../sight";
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
  /** Adds a step to the end of the program, with any poses it goes to that aren't saved yet. */
  add(snippet: string, values: Values, poses?: Poses): void;
  /** Shows the robot where its player has it, after moving it. */
  moved(): void;
  /** Takes in that the lesson's example is another program now. */
  replan(): void;
  /** Puts the tag somewhere else: in the lesson that's open, or else in the person's own try-out. */
  moveTag(tag: TagSpot): void;
  /** Plays what's on the stage, from the start. */
  play(): void;
  /** Opens the lesson about a snippet. */
  read(snippet: string): void;
  /** Closes the lesson that's open, and goes back to where it was opened. */
  close(): void;
  /** Draws the open tab again, soon. */
  render(): void;
  /** Starts the next drawing of the robot tab from the top. */
  toTop(): void;
}
