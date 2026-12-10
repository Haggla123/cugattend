import { applyDecorators, SetMetadata } from '@nestjs/common';

export const STUDENT_HISTORY_TOKEN_ALLOWED = 'studentHistoryTokenAllowed';
export const STUDENT_HISTORY_TOKEN_REQUIRED = 'studentHistoryTokenRequired';
export const AllowStudentHistoryToken = () => SetMetadata(STUDENT_HISTORY_TOKEN_ALLOWED, true);
export const RequireStudentHistoryToken = () =>
  applyDecorators(
    SetMetadata(STUDENT_HISTORY_TOKEN_ALLOWED, true),
    SetMetadata(STUDENT_HISTORY_TOKEN_REQUIRED, true),
  );
