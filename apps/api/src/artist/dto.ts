import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, IsUrl, Length, Matches, Max, MaxLength, Min, ValidateIf,
} from 'class-validator';
import type { ArtistApplicationStatus, ArtistReviewAction, ArtistVerification } from '../generated/prisma/client.js';
import { EVIDENCE_ID, EVIDENCE_MAX_BYTES, EVIDENCE_MIMES, type EvidenceMime } from './onboarding.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
// PostgreSQL rejects NUL, and these controls are not valid in user-facing text.
// eslint-disable-next-line no-control-regex
const cleanText = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]+$/u;
const present = (_: object, value: unknown) => value !== undefined;
const hasValue = (_: object, value: unknown) => value !== undefined && value !== null;

export class ArtistApplicationDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 255 })
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  @Matches(cleanText)
  displayName!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Length(1, 1000)
  @Matches(cleanText)
  statement!: string;

  @ApiProperty({ type: [String], minItems: 1, maxItems: 5 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ArrayUnique()
  @Matches(EVIDENCE_ID, { each: true })
  portfolioMediaIds!: string[];
}

export class ReviewDecisionDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Length(1, 1000)
  @Matches(cleanText)
  reason!: string;

  @ApiPropertyOptional({ type: String, description: 'Required for rejection and information requests.' })
  @ValidateIf(present)
  @Transform(trim)
  @IsString()
  @Length(1, 1000)
  @Matches(cleanText)
  applicantMessage?: string;
}

export class QueueQueryDto {
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ type: String })
  @ValidateIf(present)
  @IsString()
  @MaxLength(160)
  cursor?: string;
}

export class UploadEvidenceDto {
  @ApiProperty({ enum: EVIDENCE_MIMES })
  @IsIn(EVIDENCE_MIMES)
  mimeType!: EvidenceMime;

  @ApiProperty({ type: Number, minimum: 1, maximum: EVIDENCE_MAX_BYTES })
  @IsInt()
  @Min(1)
  @Max(EVIDENCE_MAX_BYTES)
  sizeBytes!: number;
}

export class ProfileUpdateDto {
  @ApiPropertyOptional({ type: String, maxLength: 255 })
  @ValidateIf(present)
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  @Matches(cleanText)
  displayName?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @ValidateIf(hasValue)
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  @Matches(cleanText)
  statement?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 255 })
  @ValidateIf(hasValue)
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  @Matches(cleanText)
  location?: string | null;

  @ApiPropertyOptional({ type: [String], maxItems: 5 })
  @ValidateIf(present)
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @MaxLength(500, { each: true })
  @IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true }, { each: true })
  links?: string[];
}

export class ApplicationSummaryDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ enum: ['pending', 'information_required', 'approved', 'rejected'] }) status!: ArtistApplicationStatus;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: String, format: 'date-time' }) submittedAt!: string;
}

class DecisionSummaryDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ enum: ['approve', 'reject', 'request_information'] }) action!: ArtistReviewAction;
  @ApiProperty({ type: String, format: 'date-time' }) decidedAt!: string;
}

export class ReviewResultDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ enum: ['pending', 'information_required', 'approved', 'rejected'] }) status!: ArtistApplicationStatus;
  @ApiProperty({ type: Number }) version!: number;
  @ApiProperty({ type: DecisionSummaryDto }) decision!: DecisionSummaryDto;
}

export class ArtistProfileDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) displayName!: string;
  @ApiProperty({ type: String }) slug!: string;
  @ApiProperty({ type: String, nullable: true }) statement!: string | null;
  @ApiProperty({ type: String, nullable: true }) location!: string | null;
  @ApiProperty({ type: String, nullable: true }) avatarMediaId!: null;
  @ApiProperty({ enum: ['not_applied', 'pending', 'approved', 'rejected', 'suspended'] }) status!: ArtistVerification;
  @ApiProperty({ type: [String] }) links!: string[];
}

export class PublicArtistPaginationDto {
  @ApiProperty({ type: Boolean }) hasMore!: boolean;
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class PublicArtistPageDto {
  @ApiProperty({ type: [ArtistProfileDto] }) data!: ArtistProfileDto[];
  @ApiProperty({ type: PublicArtistPaginationDto }) pagination!: PublicArtistPaginationDto;
}

export class OwnArtistProfileDto extends ArtistProfileDto {
  @ApiProperty({ enum: ['private', 'public'] }) visibility!: 'private' | 'public';
  @ApiProperty({ type: Number }) version!: number;
}
