import { readFileSync } from 'node:fs';
import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'node:os';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { BillingService } from './billing.service';
import { ContractsService } from './contracts.service';
import {
  Contract,
  ContractStatus,
  ContractTemplate,
  Discount,
  DiscountKind,
  DiscountReason,
  Expense,
  Invoice,
  InvoiceStatus,
  MentorPayroll,
  MentorPayScheme,
  Payment,
  PaymentReminder,
  PayrollStatus,
  PaySchemeType,
  Recalculation,
  RecalcReason,
  Tariff,
  TariffType,
} from './finance.entities';
import { PayrollService } from './payroll.service';
import { StudentPaymentsController } from './student-payments.controller';

const PERIOD = /^\d{4}-\d{2}-01$/;
const uuid = new ParseUUIDPipe();
const nullable = (_: unknown, v: unknown) => v !== null;

/* ---------- DTOs ---------- */

class TariffDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @ValidateIf(nullable) @IsUUID() courseId?: string | null;
  @IsEnum(TariffType) type: TariffType;
  @IsInt() @Min(0) price: number;
  @IsInt() @Min(1) @Max(100) lessonsPerPeriod: number;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class DiscountDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsEnum(DiscountKind) kind: DiscountKind;
  @IsInt() @Min(0) value: number;
  @IsOptional() @IsEnum(DiscountReason) reason?: DiscountReason;
  @IsOptional() @ValidateIf(nullable) @IsDateString() validTo?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class TemplateDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsString() @MinLength(10) @MaxLength(100_000) body: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class ContractDto {
  @IsUUID() studentId: string;
  @IsUUID() parentId: string;
  @IsUUID() tariffId: string;
  @IsOptional() @ValidateIf(nullable) @IsUUID() discountId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() templateId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() groupId?: string | null;
  @IsDateString() startDate: string;
  @IsOptional() @ValidateIf(nullable) @IsDateString() endDate?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsInt() @Min(1) @Max(31) paymentDay?: number | null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(2000) notes?: string | null;
  @IsOptional() @IsBoolean() activate?: boolean;
}

class ContractUpdateDto {
  @IsOptional() @IsUUID() tariffId?: string;
  @IsOptional() @ValidateIf(nullable) @IsUUID() discountId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() templateId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() groupId?: string | null;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @ValidateIf(nullable) @IsDateString() endDate?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsInt() @Min(1) @Max(31) paymentDay?: number | null;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(2000) notes?: string | null;
}

class ContractQuery {
  @IsOptional() @IsEnum(ContractStatus) status?: ContractStatus;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() parentId?: string;
}

class TerminateDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

class ProlongDto {
  @IsDateString() endDate: string;
}

class PeriodDto {
  @Matches(PERIOD, { message: 'Период: ГГГГ-ММ-01' }) period: string;
}

class InvoiceQuery {
  @IsOptional() @Matches(PERIOD) period?: string;
  @IsOptional() @IsEnum(InvoiceStatus) status?: InvoiceStatus;
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}

class PaymentLookupQuery {
  @IsString() @MinLength(10) @MaxLength(32) phone: string;
}

class PaymentDto {
  @IsInt() @Min(1) amount: number;
  @IsString() @MinLength(1) @MaxLength(60) method: string;
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

class BulkPaymentDto extends PaymentDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(200) @IsUUID('4', { each: true }) invoiceIds: string[];
}

class RecalcDto {
  @IsOptional() @IsUUID() invoiceId?: string;
  @IsOptional() @IsUUID() contractId?: string;
  @IsEnum(RecalcReason) reason: RecalcReason;
  @IsInt() amount: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

class CancelDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

class ReminderDto {
  @IsOptional() @IsUUID() invoiceId?: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsDateString() remindAt: string;
  @IsOptional() @IsString() @MaxLength(1000) text?: string;
}

class SchemeDto {
  @IsEnum(PaySchemeType) type: PaySchemeType;
  @IsInt() @Min(0) rate: number;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(500) comment?: string | null;
}

class PayrollUpdateDto {
  @IsOptional() @IsInt() @Min(0) bonus?: number;
  @IsOptional() @IsInt() @Min(0) deduction?: number;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(1000) comment?: string | null;
  @IsOptional() @IsEnum(PayrollStatus) status?: PayrollStatus;
}

class ExpenseDto {
  @IsString() @MinLength(1) @MaxLength(60) category: string;
  @IsInt() @Min(1) amount: number;
  @IsDateString() date: string;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(1000) comment?: string | null;
}

class ExpenseQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsString() category?: string;
}

class LessonPriceQuery {
  @IsUUID() contractId: string;
}

type Upload = { path: string; originalname: string; mimetype: string; size: number };

function sendFile(res: Response, f: { body: NodeJS.ReadableStream; size?: number; contentType?: string; filename: string }, inline = true) {
  res.set({
    'Content-Type': f.contentType ?? 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
    'Cache-Control': 'private, no-store',
    ...(f.size ? { 'Content-Length': String(f.size) } : {}),
  });
  return new StreamableFile(f.body as never);
}

/* ---------- admin: price list, contracts ---------- */

@ApiTags('finance')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get('contract-kz-form')
  kzForm(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(readFileSync(__dirname + '/s7-kz.pdf'), { type: 'application/pdf' });
  }

  @Get('tariffs') tariffs() {
    return this.contracts.tariffs();
  }
  @Post('tariffs') createTariff(@Body() dto: TariffDto, @CurrentUser() a: Actor) {
    return this.contracts.saveTariff(a, null, dto);
  }
  @Patch('tariffs/:id') updateTariff(@Param('id', uuid) id: string, @Body() dto: TariffDto, @CurrentUser() a: Actor) {
    return this.contracts.saveTariff(a, id, dto);
  }

  @Get('discounts') discounts() {
    return this.contracts.discounts();
  }
  @Post('discounts') createDiscount(@Body() dto: DiscountDto, @CurrentUser() a: Actor) {
    return this.contracts.saveDiscount(a, null, dto);
  }
  @Patch('discounts/:id') updateDiscount(@Param('id', uuid) id: string, @Body() dto: DiscountDto, @CurrentUser() a: Actor) {
    return this.contracts.saveDiscount(a, id, dto);
  }

  @Get('contract-templates') templates() {
    return this.contracts.templates();
  }
  @Post('contract-templates') createTemplate(@Body() dto: TemplateDto, @CurrentUser() a: Actor) {
    return this.contracts.saveTemplate(a, null, dto);
  }
  @Patch('contract-templates/:id') updateTemplate(@Param('id', uuid) id: string, @Body() dto: TemplateDto, @CurrentUser() a: Actor) {
    return this.contracts.saveTemplate(a, id, dto);
  }

  @Get('contracts') list(@Query() q: ContractQuery) {
    return this.contracts.list(q);
  }
  @Post('contracts') create(@Body() dto: ContractDto, @CurrentUser() a: Actor) {
    return this.contracts.create(a, dto);
  }
  @Get('contracts/:id') get(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.contracts.get(a, id);
  }
  @Patch('contracts/:id') update(@Param('id', uuid) id: string, @Body() dto: ContractUpdateDto, @CurrentUser() a: Actor) {
    return this.contracts.update(a, id, dto);
  }
  @Delete('contracts/:id') remove(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.contracts.remove(a, id);
  }
  @Post('contracts/:id/activate') activate(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.contracts.activate(a, id);
  }
  @Post('contracts/:id/terminate') terminate(@Param('id', uuid) id: string, @Body() dto: TerminateDto, @CurrentUser() a: Actor) {
    return this.contracts.terminate(a, id, dto);
  }
  @Post('contracts/:id/prolong') prolong(@Param('id', uuid) id: string, @Body() dto: ProlongDto, @CurrentUser() a: Actor) {
    return this.contracts.prolong(a, id, dto.endDate);
  }

  @Post('contracts/:id/scan')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: 20 * 1024 * 1024 } }))
  uploadScan(@Param('id', uuid) id: string, @UploadedFile() file: Upload, @CurrentUser() a: Actor) {
    return this.contracts.uploadScan(a, id, file);
  }
}

/** Contract files: admin and the owning parent (checked in the service). */
@ApiTags('finance')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.PARENT)
@Controller('contracts')
export class ContractFilesController {
  constructor(private readonly contracts: ContractsService) {}

  @Get(':id/pdf') async pdf(@Param('id', uuid) id: string, @CurrentUser() a: Actor, @Res({ passthrough: true }) res: Response) {
    return sendFile(res, await this.contracts.pdf(a, id));
  }
  @Get(':id/scan-file') async scan(@Param('id', uuid) id: string, @CurrentUser() a: Actor, @Res({ passthrough: true }) res: Response) {
    return sendFile(res, await this.contracts.scan(a, id));
  }
}

/* ---------- invoices, payments, reminders ---------- */

@ApiTags('finance')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Post('invoices/generate') generate(@Body() dto: PeriodDto, @CurrentUser() a: Actor) {
    return this.billing.generate(a, dto.period);
  }

  @Get('payments/lookup') lookupByPayerPhone(@Query() q: PaymentLookupQuery) {
    return this.billing.paymentCandidates(q.phone);
  }
  @Get('invoices') list(@Query() q: InvoiceQuery) {
    return this.billing.list(q);
  }
  @Post('payments/bulk') bulkPay(@Body() dto: BulkPaymentDto, @CurrentUser() a: Actor) {
    return this.billing.addBulkPayments(a, dto);
  }
  @Roles(Role.ADMIN, Role.PARENT) @Get('invoices/:id') get(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.billing.get(a, id);
  }
  @Post('invoices/:id/payments') pay(@Param('id', uuid) id: string, @Body() dto: PaymentDto, @CurrentUser() a: Actor) {
    return this.billing.addPayment(a, id, dto);
  }
  @Delete('payments/:id') removePayment(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.billing.removePayment(a, id);
  }
  @Post('invoices/:id/cancel') cancel(@Param('id', uuid) id: string, @Body() dto: CancelDto, @CurrentUser() a: Actor) {
    return this.billing.cancelInvoice(a, id, dto.reason);
  }
  @Post('recalculations') recalc(@Body() dto: RecalcDto, @CurrentUser() a: Actor) {
    return this.billing.addRecalc(a, dto);
  }
  @Get('recalculations/lesson-price') lessonPrice(@Query() q: LessonPriceQuery) {
    return this.billing.lessonPriceOf(q.contractId);
  }
  @Post('payment-reminders') remind(@Body() dto: ReminderDto, @CurrentUser() a: Actor) {
    return this.billing.addReminder(a, dto);
  }
  @Delete('payment-reminders/:id') cancelReminder(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.billing.cancelReminder(a, id);
  }

  /** Parent cabinet: own invoices, payments and contracts. */
  @Roles(Role.PARENT) @Get('finance/my') mine(@CurrentUser() a: Actor) {
    return this.billing.mine(a);
  }
}

/* ---------- payroll & expenses ---------- */

@ApiTags('finance')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get('payroll/schemes') schemes() {
    return this.payroll.schemes();
  }
  @Put('payroll/schemes/:mentorId') saveScheme(@Param('mentorId', uuid) mentorId: string, @Body() dto: SchemeDto, @CurrentUser() a: Actor) {
    return this.payroll.saveScheme(a, mentorId, dto);
  }
  @Get('payroll') list(@Query() q: PeriodDto) {
    return this.payroll.list(q.period);
  }
  @Post('payroll/calculate') calculate(@Body() dto: PeriodDto, @CurrentUser() a: Actor) {
    return this.payroll.calculate(a, dto.period);
  }
  @Patch('payroll/:id') update(@Param('id', uuid) id: string, @Body() dto: PayrollUpdateDto, @CurrentUser() a: Actor) {
    return this.payroll.update(a, id, dto);
  }
  @Roles(Role.MENTOR) @Get('payroll/my') mine(@CurrentUser() a: Actor) {
    return this.payroll.mine(a);
  }

  @Get('expenses') expenses(@Query() q: ExpenseQuery) {
    return this.payroll.expenses(q);
  }
  @Post('expenses') createExpense(@Body() dto: ExpenseDto, @CurrentUser() a: Actor) {
    return this.payroll.saveExpense(a, null, dto);
  }
  @Patch('expenses/:id') updateExpense(@Param('id', uuid) id: string, @Body() dto: ExpenseDto, @CurrentUser() a: Actor) {
    return this.payroll.saveExpense(a, id, dto);
  }
  @Delete('expenses/:id') removeExpense(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.payroll.removeExpense(a, id);
  }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Tariff,
      Discount,
      ContractTemplate,
      Contract,
      Invoice,
      Payment,
      Recalculation,
      PaymentReminder,
      MentorPayScheme,
      MentorPayroll,
      Expense,
    ]),
  ],
  controllers: [ContractsController, ContractFilesController, BillingController, PayrollController, StudentPaymentsController],
  providers: [BillingService, ContractsService, PayrollService],
  exports: [BillingService, ContractsService, PayrollService],
})
export class FinanceModule {}
