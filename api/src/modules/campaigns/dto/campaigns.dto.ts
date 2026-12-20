import {
  ArrayMaxSize,
  ArrayUnique,
  IsNotEmpty,
  ValidateNested,
  IsArray,
  IsBoolean,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';

export class CampaignItemPriceDto {
  @ApiProperty()
  @IsUUID('4')
  productId!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Boş = varyantsız ürün' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string | null;

  @ApiProperty({
    example: 349.9,
    description: 'Kampanya süresince satış fiyatı (KDV dahil)',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  @IsNotEmpty()
  price!: number;
}

export class CreateCampaignDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  slug?: string;

  @ApiPropertyOptional({
    example: 15,
    description: 'Genel indirim yüzdesi 0–90 (0 = yalnız ürün bazlı fiyatlar)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(90)
  discountPercent?: number;

  @ApiPropertyOptional({
    type: [CampaignItemPriceDto],
    description: 'Ürün/varyant bazlı sabit kampanya fiyatları',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CampaignItemPriceDto)
  itemPrices?: CampaignItemPriceDto[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Boş = tüm ürünler',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  productIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCampaignDto extends PartialType(CreateCampaignDto) {}
