export interface Phone {
  label: string;
  number: string;
}

export interface Contact {
  id: string;
  fullName: string;
  position: string;
  division: string;
  department: string;
  phones: Phone[];
}
