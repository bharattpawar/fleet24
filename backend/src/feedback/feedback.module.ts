import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminFeedbackController, CustomerFeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({
  imports: [AuthModule],
  controllers: [CustomerFeedbackController, AdminFeedbackController],
  providers: [FeedbackService],
})
export class FeedbackModule {}
