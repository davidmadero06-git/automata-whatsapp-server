import { InstanceDto } from '@api/dto/instance.dto';
import { EditLabelDto, HandleLabelDto } from '@api/dto/label.dto';
import { WAMonitoringService } from '@api/services/monitor.service';

export class LabelController {
  constructor(private readonly waMonitor: WAMonitoringService) {}

  public async fetchLabels({ instanceName }: InstanceDto) {
    return await this.waMonitor.waInstances[instanceName].fetchLabels();
  }

  public async fetchChatLabels({ instanceName }: InstanceDto) {
    return await this.waMonitor.waInstances[instanceName].fetchChatLabels();
  }

  public async editLabel({ instanceName }: InstanceDto, data: EditLabelDto) {
    return await this.waMonitor.waInstances[instanceName].editLabel(data);
  }

  public async handleLabel({ instanceName }: InstanceDto, data: HandleLabelDto) {
    return await this.waMonitor.waInstances[instanceName].handleLabel(data);
  }
}
