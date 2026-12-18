export interface Exercise {
  id: string;
  name_en: string;
  description_en?: string;
  category?: string;
  force_type?: string;
  mechanic?: string;
  difficulty?: string;
  body_part?: string;
  primary_muscles: string[];
  secondary_muscles: string[];
  goals?: string[];
  tags?: string[];
  is_unilateral?: boolean;
  is_bodyweight?: boolean;
  instructions_en?: string[];
  tips_en?: string[];
  met?: number | null;
  images?: {
    flat?: string[] | string | Record<string, string>;
    equipment?: string[] | string;
    muscles?: string[] | string;
  };
  equipment?: string[] | string;
}
export interface ExerciseDataset {
  count: number;
  exercises: Exercise[];
}
