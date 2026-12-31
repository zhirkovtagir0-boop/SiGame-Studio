import type JSZip from "jszip";
import type { PackageView } from "./model";
import { parseDocument, serializePackage } from "./siq";

export interface Snapshot { xml: string; archive: JSZip; contentPath: string }
export function snapshot(pkg: PackageView): Snapshot {
  return { xml: serializePackage(pkg), archive: pkg.archive, contentPath: pkg.contentPath };
}
export function restore(value: Snapshot): PackageView {
  return parseDocument(value.xml, value.archive, value.contentPath);
}
export class EditHistory {
  private before: Snapshot[] = [];
  private after: Snapshot[] = [];
  private bytes = 0;
  get canUndo(): boolean { return !!this.before.length; }
  get canRedo(): boolean { return !!this.after.length; }
  clear(): void { this.before = []; this.after = []; this.bytes = 0; }
  private push(value: Snapshot): void {
    // Limit both count and XML memory; archives are shared between snapshots.
    this.before.push(value);
    this.bytes += value.xml.length * 2;
    while (this.before.length > 30 || (this.bytes > 16_000_000 && this.before.length > 1))
      this.bytes -= this.before.shift()!.xml.length * 2;
  }
  record(value: Snapshot): void {
    this.push(value);
    this.after = [];
  }
  undo(current: Snapshot): Snapshot | undefined {
    const value = this.before.pop();
    if (value) { this.bytes -= value.xml.length * 2; this.after.push(current); }
    return value;
  }
  redo(current: Snapshot): Snapshot | undefined {
    const value = this.after.pop();
    if (value) this.push(current);
    return value;
  }
}
