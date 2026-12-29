export class LabelDto {
  id?: string;
  name: string;
  color: string;
  predefinedId?: string;
}

export class EditLabelDto {
  labelId?: string;
  name?: string;
  color?: number;
  delete?: boolean;
}

export class HandleLabelDto {
  number: string;
  labelId: string;
  action: 'add' | 'remove';
}
