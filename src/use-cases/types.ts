export type DailySummary = {
  steps?: number;
  distanceMeters?: number;
  activeCalories?: number;
  totalCalories?: number;
};

export type ActivitySummary = {
  id: string;
  name?: string;
  type?: string;
  startTimeLocal?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  calories?: number;
  averageHeartRate?: number;
  aerobicTrainingEffect?: number;
};
