import { RouterBroker } from '@api/abstract/abstract.router';
import { EditLabelDto, HandleLabelDto, LabelDto } from '@api/dto/label.dto';
import { instanceSocketGuard } from '@api/guards/instance.guard';
import { labelController } from '@api/server.module';
import { editLabelSchema, handleLabelSchema } from '@validate/validate.schema';
import { RequestHandler, Router } from 'express';

import { HttpStatus } from './index.router';

export class LabelRouter extends RouterBroker {
  constructor(...guards: RequestHandler[]) {
    super();
    this.router
      .get(this.routerPath('findLabels'), ...guards, async (req, res) => {
        const response = await this.dataValidate<LabelDto>({
          request: req,
          schema: null,
          ClassRef: LabelDto,
          execute: (instance) => labelController.fetchLabels(instance),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .get(this.routerPath('findChatLabels'), ...guards, async (req, res) => {
        const response = await this.dataValidate<LabelDto>({
          request: req,
          schema: null,
          ClassRef: LabelDto,
          execute: (instance) => labelController.fetchChatLabels(instance),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('editLabel'), ...guards, instanceSocketGuard, async (req, res) => {
        const response = await this.dataValidate<EditLabelDto>({
          request: req,
          schema: editLabelSchema,
          ClassRef: EditLabelDto,
          execute: (instance, data) => labelController.editLabel(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('handleLabel'), ...guards, instanceSocketGuard, async (req, res) => {
        const response = await this.dataValidate<HandleLabelDto>({
          request: req,
          schema: handleLabelSchema,
          ClassRef: HandleLabelDto,
          execute: (instance, data) => labelController.handleLabel(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      });
  }

  public readonly router: Router = Router();
}
