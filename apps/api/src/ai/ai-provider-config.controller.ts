import { Body, Controller, Delete, Get, Param, ParseEnumPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { AiProvider } from './ai-provider-config.entity';
import { AiProviderConfigService } from './ai-provider-config.service';

class UpdateAiProviderDto {
  @IsOptional() @IsString() @MinLength(8) @MaxLength(2000) apiKey?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) model?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai/providers')
@Roles(Role.ADMIN)
export class AiProviderConfigController {
  constructor(private readonly configs: AiProviderConfigService) {}
  @Get() list() {
    return this.configs.list();
  }
  @Put(':provider') update(@Param('provider', new ParseEnumPipe(AiProvider)) provider: AiProvider, @Body() dto: UpdateAiProviderDto) {
    return this.configs.update(provider, dto);
  }
  @Delete(':provider/api-key') removeApiKey(@Param('provider', new ParseEnumPipe(AiProvider)) provider: AiProvider) {
    return this.configs.removeApiKey(provider);
  }
}
