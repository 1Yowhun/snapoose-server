import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ProductService } from './product.service.js';
import {
  CreateProductDto,
  FilterProductDto,
  PatchProductDto,
} from '../../../dto/product.dto.js';
import { RequestUser } from '../../../entity/requestUser.entity.js';
import { CurrentUser } from '../../../common/decorators/currentUser.decorator.js';
import { ResponseMessage } from '../../../common/decorators/metadata.decorator.js';
import { SetActiveDto } from '../../../dto/setActive.dto.js';

@Controller('product')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Post()
  @ResponseMessage('Product created successfully')
  @Header('content-type', 'application/json')
  async createProduct(
    @Body() dto: CreateProductDto,
    @CurrentUser()
    user: RequestUser,
  ) {
    await this.productService.postProduct(dto, user.tenantId, user.sub);
  }

  @ResponseMessage('Product status updated successfully')
  @Patch(':id')
  async updateProduct(
    @CurrentUser() user: RequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PatchProductDto,
  ) {
    return await this.productService.updateData(
      user.tenantId,
      id,
      dto,
      user.sub,
    );
  }

  @Get()
  @ResponseMessage('Products retrieved successfully')
  @Header('content-type', 'application/json')
  async getListProduct(
    @CurrentUser()
    user: RequestUser,
    @Query() filter: FilterProductDto,
  ) {
    return await this.productService.getProduct(
      user.tenantId,
      filter,
      user.sub,
    );
  }
}
