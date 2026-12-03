export interface LineRange {
  first: number;
  last: number;
}

export interface BookLine {
  text: string;
  page: number | null;
}

export interface Section {
  title: string;
  lines: LineRange;
  children: Section[];
}

export interface Book {
  title: string;
  lines: BookLine[];
  pageLabels: string[] | null;
  sections: Section[];
}

export type ReadResult = { kind: "read"; book: Book } | { kind: "rejected"; reason: string };

export interface Reader {
  name: string;
  reads(fileName: string): boolean;
  read(bytes: Uint8Array): Promise<ReadResult>;
}
