import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { MockSmsProvider } from './sms/mock-sms.provider';
import { Msg91SmsProvider } from './sms/msg91-sms.provider';
import { SMS_PROVIDER_TOKEN } from './sms/sms-provider.interface';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [
    JwtModule.register({}),
    ConfigModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    MockSmsProvider,
    Msg91SmsProvider,
    {
      provide: SMS_PROVIDER_TOKEN,
      inject: [ConfigService, MockSmsProvider, Msg91SmsProvider],
      useFactory: (
        configService: ConfigService,
        mockSmsProvider: MockSmsProvider,
        msg91SmsProvider: Msg91SmsProvider,
      ) => {
        const provider = configService.get<string>('SMS_PROVIDER', 'mock');
        if (provider === 'msg91') {
          return msg91SmsProvider;
        }
        return mockSmsProvider;
      },
    },
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [AuthService, JwtModule, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
