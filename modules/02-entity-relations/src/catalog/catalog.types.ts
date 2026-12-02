export interface NewTeacher {
  email: string;
  fullName: string;
  bio?: string;
  phone?: string;
}
export interface NewLesson {
  title: string;
  durationMinutes: number;
}
export interface NewCourse {
  teacherId: string;
  code: string;
  title: string;
  price: number;
  tags?: string[];
  lessons?: NewLesson[];
}
export interface NewStudent {
  email: string;
  fullName: string;
}
export interface ListCoursesFilter {
  tag?: string;
  teacherId?: string;
  includeUnpublished?: boolean;
}

export interface CourseSummary {
  id: string;
  code: string;
  title: string;
  price: number;
  isPublished: boolean;
  teacherName: string;
  tags: string[];
  lessonCount: number;
  enrollmentCount: number;
}
export interface CourseDetails {
  id: string;
  code: string;
  title: string;
  price: number;
  isPublished: boolean;
  teacher: {
    id: string;
    fullName: string;
    email: string;
    profile: { bio: string | null; phone: string | null } | null;
  };
  lessons: {
    id: string;
    title: string;
    position: number;
    durationMinutes: number;
  }[];
  tags: { id: string; name: string }[];
  enrollmentCount: number;
}

export interface EnrollmentSummary {
  courseId: string;
  code: string;
  title: string;
  teacherName: string;
  progress: number;
  enrolledAt: Date;
}
