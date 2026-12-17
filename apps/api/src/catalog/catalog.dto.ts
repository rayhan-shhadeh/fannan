import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsDefined, IsIn, IsInt, IsObject, IsString, Length, Matches, Max, Min,
  ValidateIf, ValidateNested,
} from 'class-validator';
import type { ArtworkType, ArtworkSupply, ArtworkReviewAction, CatalogLocale } from '../generated/prisma/client.js';
import { UploadEvidenceDto } from '../artist/dto.js';

export const PRODUCT_ID = /^prd_[A-Za-z0-9_-]{22}$/;
export const IMAGE_ID = /^ami_[A-Za-z0-9_-]{22}$/;
export const CATEGORY_ID = /^cat_[a-z0-9-]{1,60}$/;
export const maximumAmount = 999_999_999_999_999;
export const catalogModerate = 'catalog.artworks.moderate';
export const catalogSorts = ['newest', 'price-asc', 'price-desc', 'relevance'] as const;
export type CatalogSort = (typeof catalogSorts)[number];
const defined = (_: object, value: unknown) => value !== undefined;
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
// PostgreSQL text cannot store NUL or malformed surrogate pairs.
// eslint-disable-next-line no-control-regex
const text = /^[^\u0000\uD800-\uDFFF]+$/u;

class PriceDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: maximumAmount })
  @IsInt() @Min(1) @Max(maximumAmount)
  amountMinor!: number;

  @ApiProperty({ enum: ['ILS'] })
  @IsIn(['ILS'])
  currency!: 'ILS';
}

class DimensionsDto {
  @ApiProperty({ type: Number }) @IsInt() @Min(1) @Max(100_000)
  widthMm!: number;

  @ApiProperty({ type: Number }) @IsInt() @Min(1) @Max(100_000)
  heightMm!: number;

  @ApiPropertyOptional({ type: Number }) @ValidateIf(defined) @IsInt() @Min(1) @Max(100_000)
  depthMm?: number;
}

class TranslationDto {
  @ApiProperty({ enum: ['ar', 'en'] }) @IsIn(['ar', 'en'])
  locale!: CatalogLocale;

  @ApiProperty({ type: String }) @Transform(trim) @IsString() @Length(1, 255) @Matches(text)
  title!: string;

  @ApiProperty({ type: String }) @Transform(trim) @IsString() @Length(1, 5_000) @Matches(text)
  description!: string;
}

class ArtworkImageDto {
  @ApiProperty({ type: String }) @Matches(IMAGE_ID)
  id!: string;

  @ApiProperty({ type: String }) @Transform(trim) @IsString() @Length(1, 255) @Matches(text)
  alt!: string;
}

export class EditArtworkDto {
  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 255) @Matches(text)
  title?: string;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 5_000) @Matches(text)
  description?: string;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 120) @Matches(text)
  medium?: string;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 120) @Matches(text)
  edition?: string;

  @ApiPropertyOptional({ type: Number }) @ValidateIf(defined) @IsInt() @Min(1) @Max(9999)
  year?: number;

  @ApiPropertyOptional({ type: [String] }) @ValidateIf(defined) @IsArray() @ArrayMaxSize(12) @ArrayUnique()
  @Length(1, 100, { each: true }) @Matches(text, { each: true })
  materials?: string[];

  @ApiPropertyOptional({ type: PriceDto }) @ValidateIf(defined) @IsObject() @ValidateNested() @Type(() => PriceDto)
  price?: PriceDto;

  @ApiPropertyOptional({ type: DimensionsDto }) @ValidateIf(defined) @IsObject() @ValidateNested() @Type(() => DimensionsDto)
  dimensions?: DimensionsDto;

  @ApiPropertyOptional({ type: [String] }) @ValidateIf(defined) @IsArray() @ArrayMaxSize(8) @ArrayUnique()
  @Matches(CATEGORY_ID, { each: true })
  categoryIds?: string[];

  @ApiPropertyOptional({ type: [String] }) @ValidateIf(defined) @IsArray() @ArrayMaxSize(12) @ArrayUnique()
  @Matches(/^[a-z0-9][a-z0-9-]{0,79}$/, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [ArtworkImageDto] }) @ValidateIf(defined) @IsArray() @ArrayMaxSize(8)
  @ValidateNested({ each: true }) @Type(() => ArtworkImageDto)
  media?: ArtworkImageDto[];

  @ApiPropertyOptional({ type: [TranslationDto] }) @ValidateIf(defined) @IsArray() @ArrayMaxSize(1)
  @ValidateNested({ each: true }) @Type(() => TranslationDto)
  translations?: TranslationDto[];
}

export class StockDto {
  @ApiProperty({ type: Number }) @IsInt() @Min(0) @Max(1_000_000)
  quantityAvailable!: number;

  @ApiPropertyOptional({ type: Number }) @ValidateIf(defined) @IsInt() @Min(1) @Max(1_000_000)
  quantityTotal?: number;
}

export class UploadArtworkDto extends UploadEvidenceDto {
  @ApiProperty({ type: String, description: 'SHA-256 of the uploaded file, as lowercase hexadecimal.' })
  @Matches(/^[0-9a-f]{64}$/)
  sha256!: string;
}

export class CreateArtworkDto extends EditArtworkDto {
  @ApiProperty({ enum: ['physical', 'digital'] }) @IsIn(['physical', 'digital'])
  type!: ArtworkType;

  @ApiProperty({ enum: ['unique', 'quantity'] }) @IsIn(['unique', 'quantity'])
  supplyType!: ArtworkSupply;

  @ApiProperty({ enum: ['ar', 'en'] }) @IsIn(['ar', 'en'])
  sourceLocale!: CatalogLocale;

  @ApiProperty({ type: StockDto }) @IsDefined() @IsObject() @ValidateNested() @Type(() => StockDto)
  stock!: StockDto;
}

export class ArtworkDecisionDto {
  @ApiProperty({ enum: ['approve', 'reject', 'request_revision'] })
  @IsIn(['approve', 'reject', 'request_revision'])
  action!: ArtworkReviewAction;

  @ApiProperty({ type: String }) @Transform(trim) @IsString() @Length(1, 1000) @Matches(text)
  reason!: string;
}

export class PageDto {
  @ApiPropertyOptional({ type: Number, default: 20 }) @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 20;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @IsString() @Length(1, 300)
  cursor?: string;
}

export class LocaleDto {
  @ApiPropertyOptional({ enum: ['ar', 'en'] }) @ValidateIf(defined) @IsIn(['ar', 'en'])
  locale?: CatalogLocale;
}

export class CatalogQueryDto extends PageDto {
  @ApiPropertyOptional({ enum: ['ar', 'en'] }) @ValidateIf(defined) @IsIn(['ar', 'en'])
  locale?: CatalogLocale;

  @ApiPropertyOptional({ enum: catalogSorts }) @ValidateIf(defined) @IsIn(catalogSorts)
  sort?: CatalogSort;

  @ApiPropertyOptional({ name: 'category-id', type: String }) @ValidateIf(defined) @Matches(CATEGORY_ID)
  'category-id'?: string;

  @ApiPropertyOptional({ name: 'artist-id', type: String }) @ValidateIf(defined) @Matches(/^art_[A-Za-z0-9_-]{22}$/)
  'artist-id'?: string;

  @ApiPropertyOptional({ enum: ['physical', 'digital'] }) @ValidateIf(defined) @IsIn(['physical', 'digital'])
  kind?: ArtworkType;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 120) @Matches(text)
  medium?: string;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 255) @Matches(text)
  location?: string;

  @ApiPropertyOptional({ type: String }) @ValidateIf(defined) @Matches(/^[a-z0-9][a-z0-9-]{0,79}$/)
  tag?: string;

  @ApiPropertyOptional({ enum: ['in-stock', 'out-of-stock'] }) @ValidateIf(defined) @IsIn(['in-stock', 'out-of-stock'])
  availability?: 'in-stock' | 'out-of-stock';

  @ApiPropertyOptional({ name: 'min-price', type: Number }) @ValidateIf(defined) @Type(() => Number) @IsInt() @Min(0) @Max(maximumAmount)
  'min-price'?: number;

  @ApiPropertyOptional({ name: 'max-price', type: Number }) @ValidateIf(defined) @Type(() => Number) @IsInt() @Min(0) @Max(maximumAmount)
  'max-price'?: number;
}

export class SearchQueryDto extends CatalogQueryDto {
  @ApiProperty({ type: String }) @Transform(trim) @IsString() @Length(2, 120) @Matches(text)
  q!: string;

  @ApiPropertyOptional({ enum: ['product', 'artist'], default: 'product' }) @ValidateIf(defined) @IsIn(['product', 'artist'])
  type?: 'product' | 'artist';
}

export class CategoryQueryDto extends PageDto {
  @ApiPropertyOptional({ enum: ['ar', 'en'] }) @ValidateIf(defined) @IsIn(['ar', 'en'])
  locale?: CatalogLocale;

  @ApiPropertyOptional({ name: 'parent-id', type: String }) @ValidateIf(defined) @Matches(CATEGORY_ID)
  'parent-id'?: string;
}
