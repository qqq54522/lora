// 参数详细说明
const paramDescriptions = {
    repeat: {
        name: '重复次数 (Repeat)',
        key: 'repeat',
        desc: '每张图片在一个epoch中重复训练的次数',
        detail: '重复次数决定了每张训练图片在一个epoch中被使用的次数。较高的重复次数可以让模型更好地学习图片特征，但过高可能导致过拟合。人物训练通常需要较高重复次数以捕捉面部细节，而风格训练则需要较低重复次数以保持泛化能力。',
        unit: '次'
    },
    epoch: {
        name: '训练轮数 (Epoch)',
        key: 'epoch',
        desc: '完整遍历所有训练数据的次数',
        detail: 'Epoch表示模型完整学习一遍所有训练数据的次数。更多的epoch意味着更充分的学习，但也增加了过拟合风险。建议根据训练集大小和loss曲线来调整，通常在loss不再明显下降时停止。',
        unit: '轮'
    },
    network_dim: {
        name: '网络维度 (Network Dim)',
        key: 'network_dim',
        desc: 'LoRA网络的秩，决定模型容量',
        detail: 'Network Dim（也称为Rank）决定了LoRA适配器的表达能力。较高的dim可以学习更复杂的特征，但会增加模型大小和训练时间。人物和产品通常需要较高dim（64-128）来捕捉细节，风格训练可以使用较低dim（16-32）。',
        unit: ''
    },
    network_alpha: {
        name: '网络Alpha (Network Alpha)',
        key: 'network_alpha',
        desc: '缩放因子，影响LoRA权重强度',
        detail: 'Network Alpha是一个缩放参数，通常设置为与dim相同或dim的一半。它影响LoRA权重对原始模型的影响程度。alpha/dim的比值越大，LoRA的影响越强。建议初学者将alpha设为与dim相同的值。',
        unit: ''
    },
    learning_rate: {
        name: '学习率 (Learning Rate)',
        key: 'learning_rate',
        desc: '模型参数更新的步长大小',
        detail: '学习率是训练中最重要的超参数之一。过高的学习率会导致训练不稳定甚至发散，过低则训练缓慢且可能陷入局部最优。LoRA训练通常使用1e-4到2e-4的学习率。建议配合学习率调度器使用。',
        unit: ''
    },
    lr_warmup_ratio: {
        name: '预热比例 (Warmup Ratio)',
        key: 'lr_warmup_ratio',
        desc: '学习率从0逐渐增加到目标值的步数比例',
        detail: '预热阶段让学习率从很小的值逐渐增加到设定值，有助于训练初期的稳定性。比例0.1表示前10%的训练步数用于预热。对于小数据集，建议使用较小的预热比例；大数据集可以适当增加。',
        unit: ''
    },
    optimizer: {
        name: '优化器 (Optimizer)',
        key: 'optimizer',
        desc: '参数优化算法',
        detail: 'AdamW是目前最常用的优化器，结合了Adam的自适应学习率和权重衰减正则化。对于LoRA训练，AdamW8bit可以节省显存。Lion优化器在某些场景下效果更好但需要更小的学习率。',
        unit: ''
    },
    lr_scheduler: {
        name: '学习率调度器 (LR Scheduler)',
        key: 'lr_scheduler',
        desc: '学习率随训练进程的变化策略',
        detail: 'Cosine调度器让学习率按余弦曲线下降，训练后期学习率很小有助于精细调整。Constant保持恒定学习率。Cosine with restarts会周期性重置学习率，适合长时间训练。',
        unit: ''
    },
    batch_size: {
        name: '批次大小 (Batch Size)',
        key: 'batch_size',
        desc: '每次训练迭代处理的图片数量',
        detail: '较大的batch size可以提供更稳定的梯度估计，但需要更多显存。对于LoRA训练，通常使用1-4的batch size。如果显存不足，可以使用梯度累积来模拟更大的batch size。',
        unit: ''
    },
    resolution: {
        name: '训练分辨率 (Resolution)',
        key: 'resolution',
        desc: '训练图片的目标分辨率',
        detail: '分辨率应与基础模型的原生分辨率匹配。SD1.5使用512，SDXL使用1024。更高分辨率可以学习更多细节但需要更多显存和训练时间。建议使用bucket功能支持多种宽高比。',
        unit: 'px'
    },
    noise_offset: {
        name: '噪声偏移 (Noise Offset)',
        key: 'noise_offset',
        desc: '改善生成图像的对比度和亮度范围',
        detail: 'Noise Offset可以帮助模型生成更深的黑色和更亮的白色，改善整体对比度。推荐值为0.05-0.1。过高的值可能导致图像过暗或过亮。对于需要高对比度的风格特别有用。',
        unit: ''
    },
    caption_extension: {
        name: '标注文件扩展名',
        key: 'caption_extension',
        desc: '训练图片对应的文本标注文件格式',
        detail: '标注文件包含对训练图片的文字描述，帮助模型理解图片内容。.txt是最常用的格式，每张图片对应一个同名的txt文件。好的标注可以显著提升训练效果。',
        unit: ''
    },
    shuffle_caption: {
        name: '打乱标注 (Shuffle Caption)',
        key: 'shuffle_caption',
        desc: '是否随机打乱标注中的词语顺序',
        detail: '打乱标注可以防止模型过度依赖特定的词语顺序，提高泛化能力。对于包含多个标签的标注特别有用。但对于需要保持语义连贯性的描述性标注，建议关闭此选项。',
        unit: ''
    },
    keep_tokens: {
        name: '保留Token数 (Keep Tokens)',
        key: 'keep_tokens',
        desc: '打乱标注时保持前N个token不变',
        detail: '当启用shuffle_caption时，keep_tokens可以保护标注开头的重要词语（如触发词）不被打乱。设为1表示保留第一个词，通常是训练的触发词。',
        unit: '个'
    },
    clip_skip: {
        name: 'CLIP跳过层数 (CLIP Skip)',
        key: 'clip_skip',
        desc: '跳过CLIP文本编码器的最后N层',
        detail: 'CLIP Skip决定使用CLIP编码器的哪一层输出。较高的值（如2）会产生更抽象、更具艺术感的结果，较低的值（如1）则更精确地遵循提示词。动漫风格通常使用2，写实风格使用1。',
        unit: ''
    }
};

// 不同训练类型的推荐参数
const typeParams = {
    character: {
        name: '人物角色',
        icon: '👤',
        color: '#667eea',
        desc: '训练特定人物的面部特征和风格',
        params: {
            repeat: { value: 6, range: '4-8' },
            epoch: { value: 10, range: '8-15' },
            network_dim: { value: 64, range: '32-128' },
            network_alpha: { value: 64, range: '32-128' },
            learning_rate: { value: 0.0001, range: '0.00008-0.00015' },
            lr_warmup_ratio: { value: 0.1, range: '0.05-0.15' },
            optimizer: { value: 'AdamW8bit', range: 'AdamW / AdamW8bit' },
            lr_scheduler: { value: 'cosine', range: 'cosine / constant' },
            batch_size: { value: 1, range: '1-2' },
            resolution: { value: 512, range: '512-768' },
            noise_offset: { value: 0.05, range: '0-0.1' },
            caption_extension: { value: '.txt', range: '.txt' },
            shuffle_caption: { value: true, range: 'true / false' },
            keep_tokens: { value: 1, range: '1-2' },
            clip_skip: { value: 1, range: '1-2' }
        }
    },
    style: {
        name: '艺术风格',
        icon: '🎨',
        color: '#f5576c',
        desc: '学习特定的绘画或艺术风格',
        params: {
            repeat: { value: 4, range: '2-6' },
            epoch: { value: 6, range: '4-10' },
            network_dim: { value: 32, range: '16-64' },
            network_alpha: { value: 32, range: '16-64' },
            learning_rate: { value: 0.00015, range: '0.0001-0.0002' },
            lr_warmup_ratio: { value: 0.05, range: '0.03-0.1' },
            optimizer: { value: 'AdamW8bit', range: 'AdamW / AdamW8bit' },
            lr_scheduler: { value: 'cosine', range: 'cosine / cosine_with_restarts' },
            batch_size: { value: 2, range: '1-4' },
            resolution: { value: 512, range: '512-768' },
            noise_offset: { value: 0.1, range: '0.05-0.1' },
            caption_extension: { value: '.txt', range: '.txt' },
            shuffle_caption: { value: true, range: 'true / false' },
            keep_tokens: { value: 1, range: '1-2' },
            clip_skip: { value: 2, range: '1-2' }
        }
    },
    product: {
        name: '产品物品',
        icon: '📦',
        color: '#4facfe',
        desc: '训练产品外观和细节特征',
        params: {
            repeat: { value: 8, range: '6-12' },
            epoch: { value: 12, range: '10-16' },
            network_dim: { value: 64, range: '64-128' },
            network_alpha: { value: 64, range: '64-128' },
            learning_rate: { value: 0.00008, range: '0.00005-0.0001' },
            lr_warmup_ratio: { value: 0.1, range: '0.08-0.15' },
            optimizer: { value: 'AdamW8bit', range: 'AdamW / AdamW8bit' },
            lr_scheduler: { value: 'cosine', range: 'cosine / constant' },
            batch_size: { value: 1, range: '1-2' },
            resolution: { value: 768, range: '512-1024' },
            noise_offset: { value: 0.05, range: '0-0.08' },
            caption_extension: { value: '.txt', range: '.txt' },
            shuffle_caption: { value: false, range: 'true / false' },
            keep_tokens: { value: 2, range: '1-3' },
            clip_skip: { value: 1, range: '1' }
        }
    },
    concept: {
        name: '概念特效',
        icon: '✨',
        color: '#43e97b',
        desc: '学习抽象概念或视觉特效',
        params: {
            repeat: { value: 5, range: '3-8' },
            epoch: { value: 8, range: '6-12' },
            network_dim: { value: 48, range: '32-64' },
            network_alpha: { value: 48, range: '32-64' },
            learning_rate: { value: 0.00012, range: '0.0001-0.00015' },
            lr_warmup_ratio: { value: 0.08, range: '0.05-0.1' },
            optimizer: { value: 'AdamW8bit', range: 'AdamW / AdamW8bit' },
            lr_scheduler: { value: 'cosine_with_restarts', range: 'cosine / cosine_with_restarts' },
            batch_size: { value: 2, range: '1-4' },
            resolution: { value: 512, range: '512-768' },
            noise_offset: { value: 0.08, range: '0.05-0.1' },
            caption_extension: { value: '.txt', range: '.txt' },
            shuffle_caption: { value: true, range: 'true / false' },
            keep_tokens: { value: 1, range: '1-2' },
            clip_skip: { value: 2, range: '1-2' }
        }
    },
    clothing: {
        name: '服装面料',
        icon: '👗',
        color: '#fa709a',
        desc: '训练服装款式和面料纹理',
        params: {
            repeat: { value: 7, range: '5-10' },
            epoch: { value: 10, range: '8-14' },
            network_dim: { value: 64, range: '48-96' },
            network_alpha: { value: 64, range: '48-96' },
            learning_rate: { value: 0.00009, range: '0.00007-0.00012' },
            lr_warmup_ratio: { value: 0.1, range: '0.08-0.12' },
            optimizer: { value: 'AdamW8bit', range: 'AdamW / AdamW8bit' },
            lr_scheduler: { value: 'cosine', range: 'cosine / constant' },
            batch_size: { value: 1, range: '1-2' },
            resolution: { value: 768, range: '512-1024' },
            noise_offset: { value: 0.06, range: '0.03-0.08' },
            caption_extension: { value: '.txt', range: '.txt' },
            shuffle_caption: { value: true, range: 'true / false' },
            keep_tokens: { value: 2, range: '1-3' },
            clip_skip: { value: 1, range: '1-2' }
        }
    }
};

// 使用提示
const tipsMap = {
    repeat: {
        character: '人物训练建议使用6-8次重复，确保模型充分学习面部特征。如果训练集较小（<10张），可适当增加重复次数。',
        style: '风格训练使用较低重复次数（4-6次）以保持泛化能力，避免过拟合到特定图片。',
        product: '产品训练需要较高重复次数（8-12次）来捕捉产品细节和材质特征。',
        concept: '概念训练建议中等重复次数（5-8次），平衡学习效果和泛化能力。',
        clothing: '服装训练建议7-10次重复，确保学习到面料纹理和款式细节。'
    },
    epoch: {
        character: '建议训练10-15个epoch，观察loss曲线，在loss趋于平稳时停止。',
        style: '风格训练6-10个epoch即可，过多epoch可能导致风格过于僵化。',
        product: '产品训练需要12-16个epoch来充分学习产品特征。',
        concept: '概念训练8-12个epoch，注意观察生成效果避免过拟合。',
        clothing: '服装训练10-14个epoch，确保学习到完整的款式和纹理。'
    },
    learning_rate: {
        character: '人物训练使用较保守的学习率（0.0001），避免面部特征学习不稳定。',
        style: '风格训练可以使用稍高的学习率（0.00015），加快风格特征的学习。',
        product: '产品训练使用较低学习率（0.00008），确保细节学习的稳定性。',
        concept: '概念训练使用中等学习率（0.00012），平衡学习速度和稳定性。',
        clothing: '服装训练使用较低学习率（0.00009），确保纹理细节的准确学习。'
    }
};
